// Hyperliquid public market data (no key needed). Works from server and browser.
import { maxLeverage, type Candle } from "./position";

// Hyperliquid's public API is free and needs no key. To use your own node or
// a dedicated RPC provider later, set HL_API_URL / NEXT_PUBLIC_HL_WS_URL.
const INFO = (typeof process !== "undefined" && process.env?.HL_API_URL) || "https://api.hyperliquid.xyz/info";
export const HL_WS = (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_HL_WS_URL) || "wss://api.hyperliquid.xyz/ws";

// Dev only: MOCK_PRICES=1 serves fixed prices when Hyperliquid is unreachable
// (sandboxes, offline). Never set this in production.
const MOCK = typeof process !== "undefined" && process.env?.MOCK_PRICES === "1";
const MOCK_MIDS: Record<string, string> = { BTC: "80000", ETH: "3900", SOL: "190", HYPE: "41", XRP: "2.4", DOGE: "0.21", SUI: "3.1", BNB: "1100" };

async function info<T>(body: unknown): Promise<T> {
  if (MOCK) {
    const b = body as { type: string; req?: { coin: string; startTime: number } };
    // MOCK_SHIFT=0.99 moves every price 1% (to preview profit/loss states offline).
    const k = Number(process.env.MOCK_SHIFT ?? 1);
    if (b.type === "allMids") return Object.fromEntries(Object.entries(MOCK_MIDS).map(([c, v]) => [c, String(Number(v) * k)])) as T;
    if (b.type === "candleSnapshot") {
      const px = Number(MOCK_MIDS[b.req!.coin] ?? 100) * Number(process.env.MOCK_SHIFT ?? 1);
      // 60 fake 1-minute candles with a gentle random walk, so charts render offline.
      const out = []; let v = px * 0.995;
      for (let i = 0; i < 60; i++) { const o = v; v = v * (1 + (Math.sin(i / 5) * 0.0015)); out.push({ t: b.req!.startTime + i * 60_000, o: String(o), h: String(Math.max(o, v) * 1.0005), l: String(Math.min(o, v) * 0.9995), c: String(v) }); }
      return out as T;
    }
  }
  const res = await fetch(INFO, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Hyperliquid ${res.status}`);
  return res.json() as Promise<T>;
}

/** Mid prices for every perp market, e.g. { BTC: 104231.5, ETH: 3870.1 } */
export async function getMids(): Promise<Record<string, number>> {
  const raw = await info<Record<string, string>>({ type: "allMids" });
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) if (!k.startsWith("@") && !k.startsWith("#") && !k.includes("/")) out[k] = Number(v);
  return out;
}

const INTERVALS: [string, number][] = [
  ["1m", 60_000],
  ["5m", 300_000],
  ["15m", 900_000],
  ["1h", 3_600_000],
  ["4h", 14_400_000],
  ["1d", 86_400_000],
];

/** Pick the finest candle size that covers the position's age in one request (max ~5000 candles). */
export function pickInterval(ageMs: number): [string, number] {
  for (const iv of INTERVALS) if (ageMs / iv[1] < 4900) return iv;
  return INTERVALS[INTERVALS.length - 1];
}

export const INTERVAL_MS: Record<string, number> = Object.fromEntries(INTERVALS);

export async function getCandles(coin: string, startTime: number, endTime = Date.now(), interval?: string): Promise<Candle[]> {
  if (!interval || !INTERVAL_MS[interval]) [interval] = pickInterval(endTime - startTime);
  const raw = await info<{ t: number; o: string; h: string; l: string; c: string }[]>({
    type: "candleSnapshot",
    req: { coin, interval, startTime, endTime },
  });
  return raw.map((c) => ({ t: c.t, o: Number(c.o), h: Number(c.h), l: Number(c.l), c: Number(c.c) }));
}

export const MARKETS = ["BTC", "ETH", "SOL", "HYPE", "XRP", "DOGE", "SUI", "BNB"];

export interface MarketStat {
  coin: string;
  mark: number;
  prevDay: number;
  change24h: number; // fraction
  volume24h: number; // USD notional
  openInterest: number; // USD
  funding: number; // hourly rate, fraction
  maxLeverage: number; // Jupiter's limit for the market (see lib/position.ts), not Hyperliquid's
}

/** 24h stats for every perp market, from metaAndAssetCtxs. */
export async function getMarketStats(): Promise<MarketStat[]> {
  if (MOCK) {
    return Object.entries(MOCK_MIDS).map(([coin, px]) => ({ coin, mark: Number(px), prevDay: Number(px) * 0.985, change24h: 0.0152, volume24h: 1.2e9, openInterest: 8.4e8, funding: 0.0000125, maxLeverage: maxLeverage(coin) }));
  }
  const [meta, ctxs] = await info<[{ universe: { name: string; isDelisted?: boolean }[] }, { markPx: string; prevDayPx: string; dayNtlVlm: string; openInterest: string; funding: string }[]]>({ type: "metaAndAssetCtxs" });
  const out: MarketStat[] = [];
  meta.universe.forEach((u, i) => {
    const c = ctxs[i];
    if (!c || u.isDelisted) return;
    const mark = Number(c.markPx), prev = Number(c.prevDayPx);
    out.push({ coin: u.name, mark, prevDay: prev, change24h: prev ? (mark - prev) / prev : 0, volume24h: Number(c.dayNtlVlm), openInterest: Number(c.openInterest) * mark, funding: Number(c.funding), maxLeverage: maxLeverage(u.name) });
  });
  return out.sort((a, b) => b.volume24h - a.volume24h);
}
