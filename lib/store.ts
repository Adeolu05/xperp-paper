// Persistence: Redis. REDIS_URL (Railway's Redis plugin, any redis:// URL) or Upstash over REST
// (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN). Without either the app still works fully
// stateless (long signed links only); with one you get short links, a recent-calls feed and
// per-caller history.
import "server-only";
import crypto from "node:crypto";
import Redis from "ioredis";
import type { Position, Status } from "./position";

const REDIS_URL = process.env.REDIS_URL;
const URL = process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

export const storeEnabled = () => Boolean(REDIS_URL || (URL && TOKEN));

// One connection per server process. family 0 lets it reach Railway's private network over IPv6.
let client: Redis | null = null;
const redis = () => (client ??= new Redis(REDIS_URL!, { family: 0, maxRetriesPerRequest: 3 }));

/** Raw Redis command against the store. Other server modules (the fee ledger) build on this. */
export async function cmd<T = unknown>(...args: (string | number)[]): Promise<T> {
  if (REDIS_URL) {
    const [name, ...rest] = args;
    return (await redis().call(String(name), ...rest)) as T;
  }
  const res = await fetch(`${URL}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(args),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`store ${res.status}`);
  const j = (await res.json()) as { result: T; error?: string };
  if (j.error) throw new Error(j.error);
  return j.result;
}

export interface Stored {
  id: string;
  token: string;
  position: Position;
  // Filled in by the bot when it opens from a tweet / replies.
  tweetId?: string;
  replyId?: string;
  // How far (candle open time, ms) settlement has scanned without a hit. Later checks resume here.
  scanned?: number;
  // Filled in once the outcome is final.
  closed?: { status: Exclude<Status, "open">; exitPrice: number; exitTime: number; pnlPct: number; notified?: boolean; by?: "caller" | "bot" | "expiry" };
}

const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function shortId(): string {
  const b = crypto.randomBytes(7);
  let s = "";
  for (let i = 0; i < 7; i++) s += alphabet[b[i] % alphabet.length];
  return s;
}

export async function savePosition(token: string, position: Position): Promise<Stored | null> {
  if (!storeEnabled()) return null;
  const id = shortId();
  const rec: Stored = { id, token, position };
  await cmd("SET", `pos:${id}`, JSON.stringify(rec));
  await cmd("LPUSH", "recent", id);
  await cmd("LTRIM", "recent", 0, 199);
  if (position.by) { const k = `by:${position.by.toLowerCase()}`; await cmd("LPUSH", k, id); await cmd("LTRIM", k, 0, 999); await cmd("SADD", "callers", position.by.toLowerCase()); }
  await cmd("SADD", "open", id);
  // Tail counter on the call this one copies (short ids only; tokens aren't stable keys).
  // Counted per handle, so replying "tail" five times is still one tail.
  if (position.tl && !position.tl.includes(".")) {
    const who = position.by ? position.by.toLowerCase() : `anon:${id}`;
    const fresh = await cmd<number>("SADD", `tailers:${position.tl}`, who).catch(() => 1);
    if (fresh) await cmd("INCR", `tails:${position.tl}`).catch(() => {});
  }
  return rec;
}

export async function getPosition(id: string): Promise<Stored | null> {
  if (!storeEnabled()) return null;
  const raw = await cmd<string | null>("GET", `pos:${id}`);
  return raw ? (JSON.parse(raw) as Stored) : null;
}

export async function updatePosition(rec: Stored): Promise<void> {
  if (!storeEnabled()) return;
  await cmd("SET", `pos:${rec.id}`, JSON.stringify(rec));
  // A call from X owes its caller a result reply. Whoever settles it first (the bot, or a visitor opening a
  // profile), it waits in "due" until the bot says it has posted.
  if (rec.closed && rec.position.src === "x" && rec.tweetId) await cmd(rec.closed.notified ? "SREM" : "SADD", "due", rec.id);
  if (rec.closed) await cmd("SREM", "open", rec.id);
  // So a reply of "tail" under either tweet can find the call.
  if (rec.tweetId) await cmd("SET", `tweet:${rec.tweetId}`, rec.id).catch(() => {});
  if (rec.replyId) await cmd("SET", `tweet:${rec.replyId}`, rec.id).catch(() => {});
}

/** The call a tweet belongs to: the caller's tweet or the bot's reply to it. */
export async function byTweetId(tweetId: string): Promise<Stored | null> {
  if (!storeEnabled()) return null;
  const id = await cmd<string | null>("GET", `tweet:${tweetId}`).catch(() => null);
  if (id) return getPosition(id);
  // Calls from before the index existed: look through recent ones.
  const recent = await getMany(await listIds("recent", 200));
  return recent.find((s) => s.tweetId === tweetId || s.replyId === tweetId) ?? null;
}

export async function listIds(key: string, n = 50): Promise<string[]> {
  if (!storeEnabled()) return [];
  return cmd<string[]>("LRANGE", key, 0, n - 1);
}

export async function callers(): Promise<string[]> {
  if (!storeEnabled()) return [];
  return cmd<string[]>("SMEMBERS", "callers");
}

export async function openIds(): Promise<string[]> {
  if (!storeEnabled()) return [];
  return cmd<string[]>("SMEMBERS", "open");
}

/** Settled calls from X whose result hasn't been posted yet. */
export async function dueIds(): Promise<string[]> {
  if (!storeEnabled()) return [];
  return cmd<string[]>("SMEMBERS", "due");
}

export async function tailCount(id: string): Promise<number> {
  if (!storeEnabled()) return 0;
  const n = await cmd<string | number | null>("GET", `tails:${id}`).catch(() => null);
  return Number(n ?? 0) || 0;
}

export async function getMany(ids: string[]): Promise<Stored[]> {
  if (!storeEnabled() || ids.length === 0) return [];
  const raws = await cmd<(string | null)[]>("MGET", ...ids.map((i) => `pos:${i}`));
  return raws.filter((r): r is string => !!r).map((r) => JSON.parse(r) as Stored);
}

/** When each X account was made (ms), as the bot read it off the mention. The contest keeps fresh accounts out. */
export async function saveAccountCreated(handle: string, ms: number): Promise<void> {
  if (!storeEnabled() || !(ms > 0)) return;
  await cmd("SET", `acct:${handle.toLowerCase()}`, String(Math.round(ms)));
}

export async function accountsCreated(handles: string[]): Promise<Record<string, number>> {
  if (!storeEnabled() || handles.length === 0) return {};
  const raws = await cmd<(string | null)[]>("MGET", ...handles.map((h) => `acct:${h.toLowerCase()}`));
  const out: Record<string, number> = {};
  handles.forEach((h, i) => { const n = Number(raws[i]); if (n > 0) out[h.toLowerCase()] = n; });
  return out;
}

/** The call already tracked from this post, if any. "track" twice under one post gives the same call. */
export async function trackedFrom(postId: string): Promise<string | null> {
  if (!storeEnabled()) return null;
  return cmd<string | null>("GET", `track:${postId}`).catch(() => null);
}

/** Claim a post for tracking. False when another call already holds it. */
export async function claimTrack(postId: string, id: string): Promise<boolean> {
  if (!storeEnabled()) return true;
  return (await cmd<string | null>("SET", `track:${postId}`, id, "NX")) === "OK";
}
