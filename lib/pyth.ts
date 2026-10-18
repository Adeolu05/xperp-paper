// Pyth prices (server). Source of truth for entries, outcomes, closes and share images.
// Since Pyth's 2026 Core upgrade every endpoint needs an API key (sign up at Pyth Terminal):
//   PYTH_API_KEY      sent as "Authorization: Bearer <key>". Server-side only, never shipped to browsers.
//   Latest prices:    {PYTH_HERMES_URL}/v2/updates/price/latest   (default https://pyth.dourolabs.app/hermes)
//   Candles:          {PYTH_HISTORY_URL}/history                  (default https://pyth.dourolabs.app/v1/real_time)
//   PYTH_PRO_API_KEY  optional, for the History API if it needs a different (Pro) key.
//
// Market names follow Hyperliquid's ("BTC", "kPEPE"). A lowercase-k name is priced per 1000 units,
// so it maps to the base feed (PEPE) and the price is multiplied by 1000.
import type { Candle } from "./position";

const HERMES = (process.env.PYTH_HERMES_URL || "https://pyth.dourolabs.app/hermes").replace(/\/$/, "");
const HISTORY = (process.env.PYTH_HISTORY_URL || "https://pyth.dourolabs.app/v1/real_time").replace(/\/$/, "");
const KEY = process.env.PYTH_API_KEY || "";
const PRO_KEY = process.env.PYTH_PRO_API_KEY || KEY;
export const hasKey = () => !!KEY;
const auth = (k: string): HeadersInit => (k ? { authorization: `Bearer ${k}` } : {});

interface Feed { id: string; attributes: { symbol?: string; base?: string; quote_currency?: string } }
export interface FeedRef { id: string; symbol: string }

/** BASE -> feed for every Crypto.X/USD feed Hermes lists. Cached for an hour. */
let feeds: { at: number; map: Promise<Map<string, FeedRef>> } | null = null;
export async function feedMap(): Promise<Map<string, FeedRef>> {
  if (feeds && Date.now() - feeds.at < 3_600_000) return feeds.map;
  const map = loadFeeds();
  feeds = { at: Date.now(), map };
  map.catch(() => { feeds = null; }); // don't cache failures
  return map;
}

async function loadFeeds(): Promise<Map<string, FeedRef>> {
    // The feed list is still public on the legacy host; try the keyed host first.
    let res = await fetch(`${HERMES}/v2/price_feeds?asset_type=crypto`, { cache: "no-store", headers: auth(KEY) });
    if (!res.ok) res = await fetch("https://hermes.pyth.network/v2/price_feeds?asset_type=crypto", { cache: "no-store" });
    if (!res.ok) throw new Error(`pyth feeds ${res.status}`);
    const list = (await res.json()) as Feed[];
    const map = new Map<string, FeedRef>();
    for (const f of list) {
      const sym = f.attributes.symbol ?? "";
      const m = sym.match(/^Crypto\.([A-Z0-9]+)\/USD$/i);
      if (!m) continue;
      const base = m[1].toUpperCase();
      if (!map.has(base)) map.set(base, { id: f.id.startsWith("0x") ? f.id : `0x${f.id}`, symbol: `Crypto.${base}/USD` });
    }
    return map;
}

/** Market name -> { base, mult }. "kPEPE" -> PEPE ×1000. */
export function baseOf(coin: string): { base: string; mult: number } {
  return /^k[A-Z]/.test(coin) ? { base: coin.slice(1).toUpperCase(), mult: 1000 } : { base: coin.toUpperCase(), mult: 1 };
}

export async function feedFor(coin: string): Promise<FeedRef | null> {
  return (await feedMap()).get(baseOf(coin).base) ?? null;
}

// Feed ids the key isn't entitled to (a demo plan covers only some feeds). One such id makes a
// whole Hermes request fail, so they're learned by splitting failing requests and then skipped.
const denied = new Map<string, number>(); // id -> time learned
const DENY_TTL = 30 * 60_000;
const isDenied = (id: string) => { const t = denied.get(id); if (t && Date.now() - t < DENY_TTL) return true; if (t) denied.delete(id); return false; };

/** Fetch latest prices for ids. On an auth/plan error, split the batch to isolate the ids we can't use. */
async function latest(ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!ids.length) return out;
  const res = await fetch(`${HERMES}/v2/updates/price/latest?${ids.map((id) => `ids[]=${id}`).join("&")}&parsed=true&ignore_invalid_price_ids=true`, { cache: "no-store", headers: auth(KEY) });
  if (res.ok) {
    const j = (await res.json()) as { parsed?: { id: string; price: { price: string; expo: number } }[] };
    for (const p of j.parsed ?? []) out.set(p.id.startsWith("0x") ? p.id : `0x${p.id}`, Number(p.price.price) * Math.pow(10, p.price.expo));
    return out;
  }
  if (res.status !== 401 && res.status !== 403 && res.status !== 404 && res.status !== 400) throw new Error(`pyth latest ${res.status}`);
  if (ids.length === 1) { denied.set(ids[0], Date.now()); return out; }
  const mid = Math.ceil(ids.length / 2);
  const [a, b] = await Promise.all([latest(ids.slice(0, mid)), latest(ids.slice(mid))]);
  for (const [k, v] of a) out.set(k, v);
  for (const [k, v] of b) out.set(k, v);
  return out;
}

/** Latest Pyth prices for the given markets. Markets without a usable feed are left out. */
export async function getMids(coins: string[]): Promise<Record<string, number>> {
  const map = await feedMap();
  const want = coins.map((c) => ({ coin: c, ...baseOf(c) })).map((w) => ({ ...w, feed: map.get(w.base) })).filter((w) => w.feed && !isDenied(w.feed.id));
  const out: Record<string, number> = {};
  // Keep URLs a sane length.
  for (let i = 0; i < want.length; i += 80) {
    const chunk = want.slice(i, i + 80);
    const byId = await latest([...new Set(chunk.map((w) => w.feed!.id))]);
    for (const w of chunk) { const px = byId.get(w.feed!.id); if (px && px > 0) out[w.coin] = px * w.mult; }
  }
  return out;
}

const RES: Record<string, string> = { "1m": "1", "5m": "5", "15m": "15", "1h": "60", "4h": "240", "1d": "D" };

/** OHLC candles from Pyth's History API. Times in ms, like Hyperliquid's. */
export async function getCandles(coin: string, startTime: number, endTime: number, interval: string): Promise<Candle[]> {
  const { mult } = baseOf(coin);
  const feed = await feedFor(coin);
  if (!feed) throw new Error(`no pyth feed for ${coin}`);
  const from = Math.floor(startTime / 1000), to = Math.ceil(endTime / 1000);
  const url = `${HISTORY}/history?symbol=${encodeURIComponent(feed.symbol)}&resolution=${RES[interval] ?? "1"}&from=${from}&to=${to}`;
  const res = await fetch(url, { cache: "no-store", headers: auth(PRO_KEY) });
  if (!res.ok) throw new Error(`pyth candles ${res.status}`);
  const j = (await res.json()) as { s: string; t?: number[]; o?: number[]; h?: number[]; l?: number[]; c?: number[] };
  if (j.s !== "ok" || !j.t) return [];
  const out: Candle[] = [];
  for (let i = 0; i < j.t.length; i++) out.push({ t: j.t[i] * 1000, o: j.o![i] * mult, h: j.h![i] * mult, l: j.l![i] * mult, c: j.c![i] * mult });
  return out;
}
