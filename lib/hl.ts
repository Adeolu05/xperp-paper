// Hyperliquid public market data (no key needed). Works from server and browser.
import type { Candle } from "./position";

const INFO = "https://api.hyperliquid.xyz/info";
export const HL_WS = "wss://api.hyperliquid.xyz/ws";

// Dev only: MOCK_PRICES=1 serves fixed prices when Hyperliquid is unreachable
// (sandboxes, offline). Never set this in production.
const MOCK = typeof process !== "undefined" && process.env?.MOCK_PRICES === "1";
const MOCK_MIDS: Record<string, string> = { BTC: "80000", ETH: "3900", SOL: "190", HYPE: "41", XRP: "2.4", DOGE: "0.21", SUI: "3.1", BNB: "1100" };

async function info<T>(body: unknown): Promise<T> {
  if (MOCK) {
    const b = body as { type: string; req?: { coin: string; startTime: number } };
    if (b.type === "allMids") return MOCK_MIDS as T;
    if (b.type === "candleSnapshot") {
      const px = Number(MOCK_MIDS[b.req!.coin] ?? 100);
      return [{ t: b.req!.startTime, h: String(px * 1.001), l: String(px * 0.999) }] as T;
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
  for (const [k, v] of Object.entries(raw)) if (!k.startsWith("@")) out[k] = Number(v);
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

export async function getCandles(coin: string, startTime: number, endTime = Date.now()): Promise<Candle[]> {
  const [interval] = pickInterval(endTime - startTime);
  const raw = await info<{ t: number; h: string; l: string }[]>({
    type: "candleSnapshot",
    req: { coin, interval, startTime, endTime },
  });
  return raw.map((c) => ({ t: c.t, h: Number(c.h), l: Number(c.l) }));
}

export const MARKETS = ["BTC", "ETH", "SOL", "HYPE", "XRP", "DOGE", "SUI", "BNB"];
