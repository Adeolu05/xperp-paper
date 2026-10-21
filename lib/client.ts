// Browser-side data access. Goes through our own API so it works even where
// the viewer's network can't reach the price source directly.
import type { Candle } from "./position";

export async function fetchMids(coins?: string[]): Promise<Record<string, number>> {
  const r = await fetch(`/api/mids${coins && coins.length ? `?coins=${encodeURIComponent(coins.join(","))}` : ""}`, { cache: "no-store" });
  if (!r.ok) throw new Error("mids");
  return r.json();
}

export async function fetchCandles(coin: string, start: number, interval?: string): Promise<Candle[]> {
  const r = await fetch(`/api/candles?coin=${encodeURIComponent(coin)}&start=${start}${interval ? `&interval=${interval}` : ""}`, { cache: "no-store" });
  if (!r.ok) throw new Error("candles");
  return r.json();
}

import type { MarketStat } from "./markets";
export async function fetchMarkets(): Promise<MarketStat[]> {
  const r = await fetch("/api/markets", { cache: "no-store" });
  if (!r.ok) throw new Error("markets");
  return r.json();
}
