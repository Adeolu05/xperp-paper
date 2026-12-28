// @xPerpBot, mention bot.
//
//  1. Poll mentions of the bot account.
//  2. For each new mention: read it with the AI reader (lib/llmParse.ts) when a key is set, and POST
//     what it read to /api/positions (src: "x"); otherwise POST the text and the web app's rules read it.
//  3. Reply with the card link + what we understood (+ warnings), or the parse error.
//     "tail" as a reply under a call answers with the card's tail link: tailing is real money, from the
//     tailer's own wallet on the card page, so the bot opens nothing for it. "tail $25" fills the amount in.
//     "close" settles the replier's latest open call at market.
//     "track" as a reply under anyone's trade post scores that post as a call: it opens at the Pyth price
//     in the minute it was posted, and settles like any other call (the result reply lands under "track").
//  4. Every OUTCOME_CHECK_SECONDS: ask the web app for open positions that came from X,
//     and when one has closed (tp / sl / liq) reply once more in the thread, with the PnL card
//     image (bot/card.ts). The "close" reply gets the card too.
//
// State (last seen mention id) lives in bot/state.json so restarts don't re-reply.
// All position state lives in the web app's store (Redis), so this process is disposable.

import { TwitterApi } from "twitter-api-v2";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchCard, replyParams, saveDryCard, uploadCard } from "./card.ts";
import { readTail, tailLink } from "./tail.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
loadEnv(path.join(here, ".env"));
loadEnv(path.join(here, "..", ".env")); // keys kept in the repo root .env work too; bot/.env wins

// The AI reader lives in ../lib, so a bot-only image (Docker with bot/ as the build root) runs without it.
const ai = await import("../lib/llmParse.ts").catch(() => null);
const levels = await import("../lib/position.ts").catch(() => null);

const BASE = (process.env.XPERP_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const SECRET = must("BOT_SECRET");
// `npm run try "long btc 50x tp 120k sl 100k"`, no X keys needed: sends the text to the
// web app exactly like a mention would and prints the reply the bot would post.
const TRY_AT = process.argv.indexOf("--try");
const TRY = TRY_AT >= 0 ? process.argv.slice(TRY_AT + 1).join(" ").trim() : null;
const DRY = TRY !== null || process.env.DRY_RUN === "1" || process.argv.includes("--dry"); // --dry works on Windows too
// X allows 300 mention reads per 15 minutes per user (one every 3s); reads are billed per post returned,
// so an empty poll is free (docs.x.com rate limits and pricing, read 2026-10-21).
const POLL = Math.max(3, Number(process.env.POLL_SECONDS ?? 5)) * 1000;
const CHECK = Number(process.env.OUTCOME_CHECK_SECONDS ?? 10) * 1000;
// On a host with a persistent volume, point STATE_DIR at it so a redeploy keeps the last-seen mention.
const STATE = path.join(process.env.STATE_DIR || here, "state.json");
// A dry run writes the cards it would have attached here.
const DRY_CARDS = path.join(process.env.STATE_DIR || here, "dry-cards");

const x = TRY !== null ? (null as unknown as TwitterApi) : new TwitterApi({
  appKey: must("X_API_KEY"),
  appSecret: must("X_API_SECRET"),
  accessToken: must("X_ACCESS_TOKEN"),
  accessSecret: must("X_ACCESS_SECRET"),
});

interface State { sinceId?: string; botId?: string; botHandle?: string; handled: string[] }
const state: State = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : { handled: [] };
const save = () => fs.writeFileSync(STATE, JSON.stringify(state, null, 2));

async function main() {
  if (TRY !== null) {
    if (!TRY) { console.error('Usage: npm run try "long btc 50x tp 120k sl 100k"'); process.exit(1); }
    state.botHandle ??= "xPerpBot";
    log(`TRY → ${BASE} · ${aiStatus()}`);
    await handleCall(null, "you", TRY);
    return;
  }
  if (!state.botId) {
    const me = await x.v2.me();
    state.botId = me.data.id;
    state.botHandle = me.data.username;
    save();
  }
  log(`running as @${state.botHandle} → ${BASE}${DRY ? " (DRY RUN)" : ""}`);
  log(aiStatus());
  // Fresh state (first run, or the host wiped the disk): don't work through the backlog of old
  // mentions, which could mean replying to things from days ago (or, in a dry run, opening positions
  // for calls that already have one). Start from the newest one.
  if (!state.sinceId) {
    const latest = await x.v2.userMentionTimeline(state.botId!, { max_results: 5 });
    const newest = (latest.data?.data ?? []).map((t) => t.id).sort((a, b) => (BigInt(a) < BigInt(b) ? 1 : -1))[0];
    if (newest) { state.sinceId = newest; save(); log(`no saved state: starting after mention ${newest}`); }
  }
  await pollMentions();
  await checkOutcomes();
  // Each round starts after the last one ends: at a 5s poll, overlapping rounds would read the same
  // mentions (or the same settled call) twice and reply twice.
  const every = (ms: number, name: string, fn: () => Promise<void>) => {
    const run = () => { fn().catch((e) => log(`${name} error`, e?.message ?? e)).finally(() => setTimeout(run, ms)); };
    setTimeout(run, ms);
  };
  every(POLL, "poll", pollMentions);
  every(CHECK, "outcome", checkOutcomes);
}

async function pollMentions() {
  const res = await x.v2.userMentionTimeline(state.botId!, {
    since_id: state.sinceId,
    max_results: 20,
    "tweet.fields": ["author_id", "created_at", "conversation_id", "referenced_tweets"],
    expansions: ["author_id"],
    "user.fields": ["username", "created_at"],
  });
  const tweets = res.data?.data ?? [];
  const users = new Map((res.data?.includes?.users ?? []).map((u) => [u.id, u.username]));
  // Account age, so the contest can keep brand-new accounts out.
  const made = new Map((res.data?.includes?.users ?? []).map((u) => [u.id, u.created_at ? Date.parse(u.created_at) : NaN]));
  // Oldest first so sinceId advances in order.
  for (const t of tweets.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1))) {
    state.sinceId = t.id;
    if (state.handled.includes(t.id) || t.author_id === state.botId) continue;
    const handle = users.get(t.author_id!) ?? "someone";
    // Someone sharing a card link while mentioning us isn't a new call.
    const tail = readTail(t.text);
    const trackM = t.text.replace(/@\w+/g, " ").trim().match(/^track\s*(?:this|it|that)?\s*[.!]?$/i);
    const parent = t.referenced_tweets?.find((r) => r.type === "replied_to" || r.type === "quoted")?.id;
    if (t.text.includes(new URL(BASE).host)) { log(`skip share from @${handle}`); }
    else if (trackM && parent) await handleTrack(t.id, handle, parent).catch((e) => log("track error", t.id, e?.message ?? e));
    else if (tail && parent) await handleTail(t.id, handle, parent, tail.usd).catch((e) => log("tail error", t.id, e?.message ?? e));
    else if (/\bclose\b/i.test(t.text) && !/\b(long|short|buy|sell)\b/i.test(t.text)) await handleClose(t.id, handle).catch((e) => log("close error", t.id, e?.message ?? e));
    else await handleCall(t.id, handle, t.text, made.get(t.author_id!)).catch((e) => log("handle error", t.id, e?.message ?? e));
    state.handled.push(t.id);
    if (state.handled.length > 500) state.handled = state.handled.slice(-500);
    save();
  }
}

const aiStatus = () => `AI reader ${!ai || !levels ? "off (lib/ is not next to the bot)" : ai.llmEnabled() ? `on (${ai.LLM_MODEL})` : "off (no OPENROUTER_API_KEY or LLM_PARSER_KEY)"}`;

let marketList: { at: number; coins: string[] } | null = null;
async function markets(): Promise<string[] | null> {
  if (marketList && Date.now() - marketList.at < 600_000) return marketList.coins;
  const r = await fetch(`${BASE}/api/markets`);
  if (!r.ok) return marketList?.coins ?? null;
  marketList = { at: Date.now(), coins: ((await r.json()) as { coin: string }[]).map((m) => m.coin) };
  return marketList.coins;
}

type Order = { coin: string; side: "long" | "short"; leverage: number; tp: number | null; sl: number | null; tpPct: number | null; slPct: number | null };
/**
 * What the AI read, as an order for the web app. "skip" when it says the post isn't a trade.
 * null when the rules should read the text instead: no key, model down, or it read the same as the rules.
 */
async function readWithAi(text: string): Promise<{ order: Order; sideFrom: "said" | "levels" | "mood" } | "skip" | null> {
  if (!ai?.llmEnabled() || !levels) return null;
  const list = await markets();
  if (!list) return null;
  const r = await ai.parseCallSmart(text, list);
  if ("error" in r) return r.notCall ? "skip" : null;
  if (r.via === "rules") return null;
  let side = r.side;
  let sideFrom: "said" | "levels" | "mood" = "said";
  if (side == null) {
    // No long/short in the post ("btc will hit 80k"): the target against the live price says which way.
    const mids = (await (await fetch(`${BASE}/api/mids?coins=${encodeURIComponent(r.coin)}`)).json()) as Record<string, number>;
    side = levels.sideFromLevels(r.tp, r.sl, mids[r.coin]);
    sideFrom = "levels";
    if (side == null && r.lean != null) { side = r.lean; sideFrom = "mood"; }
    if (side == null) return null;
  }
  return { order: { coin: r.coin, side: side === 1 ? "long" : "short", leverage: r.leverage, tp: r.tp, sl: r.sl, tpPct: r.tpPct, slPct: r.slPct }, sideFrom };
}

async function handleCall(tweetId: string | null, handle: string, text: string, acct?: number) {
  const tweetUrl = tweetId ? `https://x.com/${handle}/status/${tweetId}` : undefined;
  const read = await readWithAi(text).catch((e) => (log("AI reader error", e?.message ?? e), null));
  // Chatter or a question: no reply at all, each one costs money.
  if (read === "skip") { log(`ignored (AI: not a call) from @${handle}: ${text.slice(0, 80)}`); return; }
  const r = await fetch(`${BASE}/api/positions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${SECRET}` },
    body: JSON.stringify({ ...(read ? read.order : { text }), by: handle, src: "x", ref: tweetUrl, margin: 100, acct: acct && acct > 0 ? acct : undefined }),
  });
  const j = (await r.json()) as { url?: string; id?: string | null; error?: string; warnings?: string[]; position?: { c: string; s: 1 | -1; l: number; e: number; t: number | null; x: number | null }; liquidation?: number; tpPct?: number | null; slPct?: number | null; contest?: string };

  let reply: string;
  if (r.status === 403) { log("BOT_SECRET rejected by the web app: it must match the web service's BOT_SECRET exactly."); }
  // Only a 422 is the user's mistake. Anything else is ours (auth, prices down, bug): log it, say nothing in public.
  if (!r.ok && r.status !== 422) { log(`api ${r.status} on call from @${handle}: ${j.error ?? ""}`); return; }
  if (!r.ok || !j.position) {
    // Only explain ourselves to people who were trying to make a call. "@xPerpBot is this real?"
    // gets no reply at all; replying to every mention would be spam, and each reply costs money.
    if (!looksLikeCall(text)) { log(`ignored (not a call) from @${handle}: ${text.slice(0, 80)}`); return; }
    reply = `@${handle} couldn't read that. ${j.error ?? ""}\nTry: "@${state.botHandle} long BTC 20x tp 90k sl 75k"`;
  } else {
    const p = j.position;
    const side = p.s === 1 ? "LONG" : "SHORT";
    const head = [
      `@${handle} paper ${side} ${p.c} ${p.l}x · entry ${fmt(p.e)}`,
      `TP ${p.t ? fmt(p.t) + pctNote(j.tpPct) : "none"} · SL ${p.x ? fmt(p.x) + pctNote(j.slPct) : "none"} · liq ${fmt(j.liquidation ?? 0)}`,
    ];
    // Optional lines, most important first; the last ones go if the reply would be over X's limit.
    const extra: string[] = [];
    if (read) extra.push("Read with AI, check the numbers. Reply \"close\" if wrong.");
    if (j.contest) extra.push(j.contest);
    if (read?.sideFrom === "levels") extra.push(p.t ? `${side === "LONG" ? "Long" : "Short"}: your target is ${p.s === 1 ? "above" : "below"} the price.` : `${side === "LONG" ? "Long" : "Short"}: your stop is ${p.s === 1 ? "below" : "above"} the price.`);
    if (j.warnings?.length) extra.push(`⚠ ${j.warnings[0]}`);
    reply = fit(head, extra, j.url!);
  }

  const replyId = tweetId ? await post(reply, tweetId) : (log("WOULD POST →", reply.replace(/\n/g, " | ")), null);
  if (j.id && replyId && tweetId) {
    await fetch(`${BASE}/api/positions/${j.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", authorization: `Bearer ${SECRET}` },
      body: JSON.stringify({ tweetId, replyId }),
    }).catch(() => {});
  }
  log(`call from @${handle}: ${text.slice(0, 60)} → ${j.url ?? j.error}`);
}

// Reply "tail" under a call, or under the bot's reply to it, to get the link that tails it with real money:
// the same setup on Jupiter, from your own wallet, where you pick the amount. Jupiter has SOL, ETH and BTC,
// from 2x to 250x on Perps and 500x up on YOLO.
async function handleTail(tweetId: string, handle: string, parentId: string, usd: number | null) {
  const feed = (await (await fetch(`${BASE}/api/feed?tweet=${parentId}`)).json()) as { items: { id: string; position: { c: string; s: 1 | -1; l: number; by?: string }; closed: unknown | null }[] };
  const it = feed.items?.[0];
  if (!it) { await post(`@${handle} I can't find a call in this thread. Reply "tail" directly under a call (or under my reply to it).`, tweetId); return; }
  if (it.closed) { await post(`@${handle} that call already settled, so there's nothing to tail.`, tweetId); return; }
  const p = it.position;
  const onJup = ["SOL", "ETH", "BTC"].includes(p.c) && p.l >= 2 && (p.l <= 250 || p.l >= 500);
  if (!onJup) { await post(`@${handle} real tails run on Jupiter: SOL, ETH and BTC, 2x to 250x or 500x and up. This ${p.c} ${p.l}x call can't be tailed there.`, tweetId); return; }
  const who = p.by ? `@${p.by}'s` : "this";
  const { line, url } = tailLink(BASE, it.id, p.l, usd);
  await post(`@${handle} tail ${who} ${p.s === 1 ? "LONG" : "SHORT"} ${p.c} ${p.l}x with real money on Jupiter, from your own wallet. ${line}\n${url}`, tweetId);
  log(`tail link for @${handle} of ${it.id}`);
}

// "@xPerpBot track" under someone's post: score that post as a call from the moment it went out.
// The poster didn't ask for this, so the reply names them without an @, and the call never ranks (tk).
const trackLog = new Map<string, number[]>();
async function handleTrack(tweetId: string, handle: string, parentId: string) {
  // Each track costs an X read and a post: 5 an hour per account, quietly ignored past that.
  const now = Date.now(), key = handle.toLowerCase();
  const recent = (trackLog.get(key) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= 5) { log(`track limit for @${handle}`); return; }
  trackLog.set(key, [...recent, now]);
  const res = await x.v2.singleTweet(parentId, { "tweet.fields": ["created_at", "author_id", "note_tweet"], expansions: ["author_id"], "user.fields": ["username"] });
  const parent = res.data;
  const author = res.includes?.users?.find((u) => u.id === parent?.author_id)?.username;
  if (!parent || !author || !parent.created_at) { await post(`@${handle} I can't read that post.`, tweetId); return; }
  if (parent.author_id === state.botId) { await post(`@${handle} reply "track" under a trader's post, not under mine.`, tweetId); return; }
  const text = (parent as { note_tweet?: { text?: string } }).note_tweet?.text ?? parent.text;
  const read = await readWithAi(text).catch(() => null);
  if (read === "skip") { await post(`@${handle} that post isn't a trade call, so there's nothing to track.`, tweetId); return; }
  const r = await fetch(`${BASE}/api/positions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${SECRET}` },
    body: JSON.stringify({ ...(read ? read.order : { text }), by: author, src: "x", ref: `https://x.com/${author}/status/${parentId}`, margin: 100, at: Date.parse(parent.created_at), track: parentId, tk: handle }),
  });
  const j = (await r.json()) as { url?: string; id?: string; error?: string; existing?: boolean; position?: { c: string; s: 1 | -1; l: number; e: number; t: number | null; x: number | null }; liquidation?: number };
  if (!r.ok && r.status !== 422) { log(`api ${r.status} on track by @${handle}: ${j.error ?? ""}`); return; }
  if (j.existing) { await post(`@${handle} already tracking that post:\n${j.url}`, tweetId); return; }
  if (!r.ok || !j.position) { await post(`@${handle} couldn't score that post. ${j.error ?? ""}`.trim(), tweetId); return; }
  const p = j.position;
  const when = new Date(parent.created_at).toISOString().slice(0, 16).replace("T", " ");
  const head = [
    `@${handle} tracking ${author}'s call from ${when} UTC: ${p.s === 1 ? "LONG" : "SHORT"} ${p.c} ${p.l}x`,
    `Entry ${fmt(p.e)} (Pyth price when it was posted) · TP ${p.t ? fmt(p.t) : "none"} · SL ${p.x ? fmt(p.x) : "none"}`,
  ];
  const replyId = await post(fit(head, ["I'll reply here when it settles."], j.url!), tweetId);
  if (j.id && replyId) await fetch(`${BASE}/api/positions/${j.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", authorization: `Bearer ${SECRET}` },
    body: JSON.stringify({ tweetId, replyId }),
  }).catch(() => {});
  log(`track by @${handle} of ${author}/${parentId} → ${j.url}`);
}

// "@xPerpBot close" settles the caller's most recent open call at the current mark.
async function handleClose(tweetId: string, handle: string) {
  const feed = (await (await fetch(`${BASE}/api/feed?by=${encodeURIComponent(handle)}&open=1&n=5`)).json()) as { items: { id: string; position: { c: string; s: 1 | -1; l: number } }[] };
  const it = feed.items?.[0];
  if (!it) { await post(`@${handle} nothing open under your handle right now.`, tweetId); return; }
  closing.add(it.id); // so the outcome check doesn't post the same result
  try { await closeAndReply(tweetId, handle, it); } finally { closing.delete(it.id); }
}

async function closeAndReply(tweetId: string, handle: string, it: { id: string; position: { c: string; s: 1 | -1; l: number } }) {
  const r = await fetch(`${BASE}/api/positions/${it.id}/close`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${SECRET}` }, body: JSON.stringify({ by: handle }) });
  const j = (await r.json()) as { outcome?: { status: string; exitPrice: number; pnlPct: number }; error?: string };
  if (!r.ok && r.status !== 422 && r.status !== 404) { log(`api ${r.status} on close by @${handle}: ${j.error ?? ""}`); return; }
  if (!r.ok || !j.outcome) { await post(`@${handle} couldn't close that: ${j.error ?? "try again"}`, tweetId); return; }
  const o = j.outcome;
  const png = await fetchCard(BASE, it.id, log);
  await post(`@${handle} closed ${it.position.s === 1 ? "long" : "short"} ${it.position.c} ${it.position.l}x at ${fmt(o.exitPrice)} (${o.pnlPct >= 0 ? "+" : ""}${o.pnlPct.toFixed(1)}%)\n${BASE}/p/${it.id}`, tweetId, png && { name: it.id, png });
  posted.add(it.id);
  if (!DRY) await markNotified(it.id);
  log(`closed ${it.id} for @${handle}`);
}

const closing = new Set<string>();             // calls handleClose is replying about right now
const failedPosts = new Map<string, number>(); // result replies X refused, by call
const posted = new Set<string>();              // results already out, in case saving that fails: never post one twice

async function checkOutcomes() {
  const r = await fetch(`${BASE}/api/feed?due=1`);
  const j = (await r.json()) as { enabled: boolean; items: DueCall[] };
  if (!j.enabled) return;
  for (const it of j.items) {
    if (posted.has(it.id)) { if (!DRY) await markNotified(it.id); continue; }
    if (closing.has(it.id)) continue;
    // One call that can't be posted (its tweet was deleted, X is having a moment) must not hold up the rest.
    try { await announce(it); } catch (e) {
      const n = (failedPosts.get(it.id) ?? 0) + 1;
      failedPosts.set(it.id, n);
      log(`result of ${it.id} not posted (try ${n}): ${e instanceof Error ? e.message : e}`);
      if (n >= 5) { await markNotified(it.id); failedPosts.delete(it.id); log(`giving up on ${it.id}`); }
    }
  }
}

type DueCall = { id: string; position: { src: string; by?: string; tk?: string; c: string; s: 1 | -1; l: number }; tweetId: string | null };
async function announce(it: DueCall) {
  if (it.position.src !== "x" || !it.tweetId) return;
  const o = (await (await fetch(`${BASE}/api/positions/${it.id}`)).json()) as { outcome: { status: string; exitPrice?: number }; pnlPct: number | null; notified: boolean; autopsyLine?: string | null };
  if (o.outcome.status === "open" || o.notified || closing.has(it.id)) return;
  const p = it.position;
  const word = ({ tp: "✅ TARGET HIT", sl: "🛑 STOPPED OUT", liq: "💀 LIQUIDATED", closed: "⏹ CLOSED" } as Record<string, string>)[o.outcome.status] ?? o.outcome.status.toUpperCase();
  // On a tracked call the poster never asked for the bot, so the @ goes to whoever tracked it.
  const who = p.tk ? `@${p.tk} ${p.by}'s` : `@${p.by}`;
  const head = `${word}: ${who} ${p.s === 1 ? "long" : "short"} ${p.c} ${p.l}x closed at ${fmt(o.outcome.exitPrice ?? 0)} (${o.pnlPct! >= 0 ? "+" : ""}${o.pnlPct!.toFixed(1)}%)`;
  const png = await fetchCard(BASE, it.id, log);
  await post(fit([head], o.autopsyLine ? [o.autopsyLine] : [], `${BASE}/p/${it.id}`), it.tweetId, png && { name: it.id, png });
  posted.add(it.id);
  // In a dry run nothing was posted, so leave it un-notified for the real bot to announce.
  if (!DRY) await markNotified(it.id);
  log(`closed ${it.id}: ${word}`);
}

async function markNotified(id: string) {
  await fetch(`${BASE}/api/positions/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", authorization: `Bearer ${SECRET}` },
    body: JSON.stringify({ notified: true }),
  }).catch(() => {});
}

async function post(text: string, inReplyTo: string, card?: { name: string; png: Buffer } | null): Promise<string | null> {
  if (DRY) { log("WOULD POST →", text.replace(/\n/g, " | ") + (card ? ` [card: ${saveDryCard(DRY_CARDS, card.name, card.png)}]` : "")); return "dry"; }
  const mediaId = card ? await uploadCard(x.v2, card.png, log) : null;
  const res = await x.v2.tweet(replyParams(text, inReplyTo, mediaId));
  return res.data.id;
}

// X counts 280 "weighted" characters: a link is 23, most emoji and symbols above U+10FF count 2.
const xLen = (s: string) => [...s.replace(/https?:\/\/\S+/g, "x".repeat(23))].reduce((a, ch) => a + ((ch.codePointAt(0) ?? 0) <= 0x10ff ? 1 : 2), 0);
function fit(head: string[], extra: string[], url: string): string {
  const keep = [...extra];
  const text = () => [...head, ...keep, url].join("\n");
  while (keep.length && xLen(text()) > 280) keep.pop();
  return text();
}
function fmt(n: number) { return n >= 100 ? n.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 }) : n.toLocaleString("en-US", { maximumSignificantDigits: 5 }); }
/** " (+200%)" after a target or stop the tweet gave as a return ("tp 3x", "sl 50%"). */
const pctNote = (pct: number | null | undefined) => (pct == null ? "" : ` (${pct > 0 ? "+" : ""}${+pct.toFixed(1)}%)`);
function log(...a: unknown[]) { console.log(new Date().toISOString().slice(11, 19), ...a); }
function must(k: string): string { const v = process.env[k]; if (!v) { console.error(`Missing env ${k} (see bot/.env.example)`); process.exit(1); } return v; }
/** A mention that mentions a side, a leverage, a target/stop or a cashtag was probably a trade attempt. */
function looksLikeCall(text: string): boolean {
  return /\b(long|short|buy|sell)(ing|ed|s)?\b/i.test(text) || /\b\d+(\.\d+)?\s*x\b|\bx\s*\d+\b/i.test(text) || /\b(tp|sl|target|stop|lev|leverage)\b/i.test(text) || /\$[a-z]{2,}/i.test(text);
}

function loadEnv(file: string) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
