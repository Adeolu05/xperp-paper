// POST /api/positions, open a paper position and get its share link.
// This is the endpoint the X bot calls later: send { text, by, src: "x", ref }.
//
// Body (either a structured order or free text):
//   { coin: "BTC", side: "long", leverage: 50, margin: 100, tp: 90000, sl: 75000, by?: "coon" }
//   tpPct / slPct in place of tp / sl: a return on margin in % ("tp 3x" = 200, "sl 50%" = -50), priced at the entry.
//   { text: "Open 50x long on btc tp 90k sl 75k", by?: "coon", src?: "x", ref?: "<tweet url>" }
//   acct: when the caller's X account was made (ms), sent by the bot; the contest keeps fresh accounts out.
//   at + track + tk (bot only): "track" replied under someone's post. at is the post's time (ms), track its id,
//   tk the handle that asked. The call opens at the Pyth price in the minute of the post, from our candles,
//   so the post must be under 7 days old. One call per post: tracking it again returns the same call.
//   real: "<signature>" marks the call as made with real money: the signed-in user's wallet must have paid for
//   that transaction, it must have landed in the last 10 minutes, and it must call Jupiter Perps or Jupiter YOLO.
import { NextResponse } from "next/server";
import type { PublicKey } from "@solana/web3.js";
import { getCandles, getMarketStats, getMids, SOURCE_NAME } from "@/lib/prices";
import { parseCall } from "@/lib/parse";
import { cached } from "@/lib/cache";
import { EXPIRY_MS, checkDraft, normalizeTheme, liqPrice, priceForReturn, fmtPct, sideName, type Position, type Side } from "@/lib/position";
import { newNonce, signPosition } from "@/lib/token";
import { baseUrl } from "@/lib/url";
import { claimTrack, saveAccountCreated, savePosition, trackedFrom } from "@/lib/store";
import { inContest } from "@/lib/contest";
import { contestNote } from "@/lib/contestBoard";
import { clientIp, isBotRequest } from "@/lib/auth";
import { allow } from "@/lib/ratelimit";
import { realUser } from "@/lib/real";
import { borrowRate } from "@/lib/borrow";
import { solana } from "@/lib/solana";
import { PERPS_PROGRAM_ID } from "@/lib/jup/perpsApi";
import { YOLO_PROGRAM_ID } from "@/lib/jup/yolo";

export const dynamic = "force-dynamic";

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

/** Why `sig` can't back a real call for this request, or null when it can. */
async function checkRealOpen(req: Request, sig: string): Promise<string | null> {
  if (!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(sig)) return "That isn't a transaction signature.";
  const me = await realUser(req);
  if (!me) return "Sign in to post a real call.";
  const conn = solana();
  let tx = null;
  for (let i = 0; i < 5 && !tx; i++) {
    tx = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }).catch(() => null);
    if (!tx) await new Promise((r) => setTimeout(r, 1500));
  }
  if (!tx) return "That transaction hasn't landed yet.";
  if (tx.meta?.err) return "That transaction failed on-chain.";
  if (!tx.blockTime || Date.now() / 1000 - tx.blockTime > 600) return "That transaction is more than 10 minutes old.";
  const keys = tx.transaction.message.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses }).staticAccountKeys.map((k: PublicKey) => k.toBase58());
  if (!me.wallets.includes(keys[0])) return "That transaction wasn't paid by your wallet.";
  const programs = new Set(tx.transaction.message.compiledInstructions.map((ix) => keys[ix.programIdIndex]));
  if (!programs.has(PERPS_PROGRAM_ID) && !programs.has(YOLO_PROGRAM_ID)) return "That isn't a Jupiter trade.";
  return null;
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Send a JSON body." }, { status: 400 });
  }

  const isBot = isBotRequest(req);
  if (!isBot) {
    // Web opens: per address, generous for people, tight for scripts.
    const ip = clientIp(req);
    if (!(await allow(`open:${ip}:m`, 20, 60)) || !(await allow(`open:${ip}:d`, 300, 86_400)))
      return NextResponse.json({ error: "Too many calls from this connection. Slow down a little." }, { status: 429 });
  }

  let coin: string, side: Side, leverage: number, tp: number | null, sl: number | null, tpPct: number | null, slPct: number | null;
  let parsedBy: "rules" | "form" = "form";
  if (typeof body.text === "string") {
    const markets = await cached("markets", 10_000, getMarketStats).then((m) => m.map((x) => x.coin)).catch(() => undefined);
    // Rules only. The AI reader runs in the bot, which holds its key, and sends what it read as a structured order.
    const parsed = parseCall(body.text.slice(0, 600), { markets });
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 422 });
    ({ coin, side, leverage, tp, sl, tpPct, slPct } = parsed);
    parsedBy = "rules";
  } else {
    coin = String(body.coin ?? "").toUpperCase();
    side = body.side === "short" || body.side === -1 ? -1 : 1;
    leverage = Number(body.leverage ?? 1);
    tp = num(body.tp);
    sl = num(body.sl);
    tpPct = num(body.tpPct);
    slPct = num(body.slPct);
    if ([tp, sl, tpPct, slPct].some(Number.isNaN)) return NextResponse.json({ error: "TP and SL must be numbers." }, { status: 422 });
  }
  const margin = Number(body.margin ?? 100);

  // Tracking someone's post: bot only, and the post's own time sets the entry.
  let trackAt: number | null = null, trackPost: string | undefined, tk: string | undefined;
  if (body.at !== undefined || body.track !== undefined || body.tk !== undefined) {
    if (!isBot) return NextResponse.json({ error: "Tracking is done by the bot." }, { status: 403 });
    const at = Number(body.at);
    trackPost = typeof body.track === "string" && /^\d{1,25}$/.test(body.track) ? body.track : undefined;
    tk = typeof body.tk === "string" ? body.tk.replace(/[^\w]/g, "").slice(0, 32) || undefined : undefined;
    if (!Number.isFinite(at) || !trackPost || !tk) return NextResponse.json({ error: "Tracking needs the post's time, id and who asked." }, { status: 400 });
    if (at > Date.now() + 60_000) return NextResponse.json({ error: "That post is from the future." }, { status: 422 });
    // Calls run 7 days, and that's also how far back our 1-minute prices go.
    if (Date.now() - at > EXPIRY_MS) return NextResponse.json({ error: "That post is more than 7 days old, past how long a call runs." }, { status: 422 });
    const had = await trackedFrom(trackPost);
    if (had) return NextResponse.json({ id: had, url: `${await baseUrl()}/p/${had}`, existing: true });
    trackAt = at;
  }

  const br = borrowRate(coin, side); // cached, and falls back to the last quoted rates, so it never fails the open
  let mids: Record<string, number>;
  try {
    mids = await getMids([coin]);
  } catch {
    return NextResponse.json({ error: `Couldn't get a ${SOURCE_NAME} price. Try again.` }, { status: 502 });
  }
  let price = mids[coin];
  if (price && trackAt != null) {
    // The Pyth price in the minute the post went out: that minute's opening price, from our own candles.
    const m = Math.floor(trackAt / 60_000) * 60_000;
    const bars = await getCandles(coin, m, m + 60_000, "1m").catch(() => []);
    const bar = bars.find((b) => b.t === m);
    if (!bar) return NextResponse.json({ error: `No ${SOURCE_NAME} price recorded for ${coin} at the time of that post.` }, { status: 422 });
    price = bar.o;
  }
  if (!price) return NextResponse.json({ error: `No ${SOURCE_NAME} price for ${coin}, so it can't be traded here.` }, { status: 422 });

  // "tp 3x", "sl 50%": priced from the entry this position gets, so the return is exact.
  const at = { s: side, e: price, l: Math.round(leverage * 10) / 10 };
  if (tpPct != null) {
    tp = priceForReturn(at, tpPct);
    if (tp == null) return NextResponse.json({ error: `A ${at.l}x ${sideName(side)} can't make ${fmtPct(tpPct)}.` }, { status: 422 });
  }
  if (slPct != null) sl = priceForReturn(at, slPct);

  const { errors, warnings } = checkDraft({ coin, side, leverage, margin, tp, sl }, price);
  if (errors.length) return NextResponse.json({ error: errors[0], errors }, { status: 422 });

  if (body.src === "x" && !isBot) return NextResponse.json({ error: "src=x is reserved for the bot." }, { status: 403 });

  let rx: string | undefined;
  if (typeof body.real === "string") {
    const why = await checkRealOpen(req, body.real);
    if (why) return NextResponse.json({ error: why }, { status: 422 });
    rx = body.real;
  }

  const by = typeof body.by === "string" ? body.by.replace(/[^\w]/g, "").slice(0, 32) || undefined : undefined;
  const position: Position = {
    v: 1,
    c: coin,
    s: side,
    l: Math.round(leverage * 10) / 10,
    m: Math.round(margin * 100) / 100,
    e: price,
    t: tp,
    x: sl,
    ts: trackAt ?? Date.now(),
    by,
    src: body.src === "x" ? "x" : "web",
    ref: typeof body.ref === "string" && /^https:\/\/(x|twitter)\.com\/[\w]+\/status\/\d+$/.test(body.ref) ? body.ref : undefined,
    tl: typeof body.tail === "string" && body.tail.length <= 400 ? body.tail : undefined,
    th: normalizeTheme(body.theme),
    rx,
    tk,
    br: await br,
    n: newNonce(),
  };

  const token = signPosition(position);
  const base = await baseUrl();
  const stored = await savePosition(token, position).catch(() => null);
  const ref = stored ? stored.id : token;
  if (stored && trackPost) await claimTrack(trackPost, stored.id).catch(() => {});
  // A bot call during the contest: remember the account's age, and tell the bot where the caller stands.
  let contest: string | undefined;
  if (isBot && position.src === "x" && by && !tk) {
    const acct = Number(body.acct);
    if (acct > 0) await saveAccountCreated(by, acct).catch(() => {});
    if (stored && inContest(position.ts)) contest = await contestNote(by, stored.id).catch(() => undefined);
  }
  return NextResponse.json({
    id: stored?.id ?? null,
    token,
    url: `${base}/p/${ref}`,
    embedUrl: `${base}/embed/${ref}`,
    longUrl: `${base}/p/${token}`,
    position,
    liquidation: liqPrice(position, position.ts),
    warnings,
    parsedBy,
    tpPct,
    slPct,
    contest,
  });
}
