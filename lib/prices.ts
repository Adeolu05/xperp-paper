// The one place the app gets prices that matter: entries, outcomes, closes, share images, charts.
// PRICE_SOURCE=pyth (default) or hl. Market metadata (which perps exist, max leverage, 24h volume)
// always comes from Hyperliquid; see getMarketStats in ./hl.
import * as hl from "./hl";
import * as pyth from "./pyth";
import { cached } from "./cache";
import type { Candle } from "./position";

// Pyth needs an API key now (PYTH_API_KEY). Without one we use Hyperliquid so the site keeps working.
export const WANTED: "pyth" | "hl" = (process.env.PRICE_SOURCE ?? process.env.NEXT_PUBLIC_PRICE_SOURCE) === "hl" ? "hl" : "pyth";
export const SOURCE: "pyth" | "hl" = WANTED === "pyth" && pyth.hasKey() ? "pyth" : "hl";
export const SOURCE_NAME = SOURCE === "pyth" ? "Pyth" : "Hyperliquid";
const MOCK = process.env.MOCK_PRICES === "1";

export { pickInterval, INTERVAL_MS } from "./hl";

/** Markets we can price: Hyperliquid perps that also have a feed in the chosen source. */
async function defaultCoins(): Promise<string[]> {
  const stats = await cached("markets", 10_000, hl.getMarketStats).catch(() => [] as hl.MarketStat[]);
  return stats.slice(0, 120).map((s) => s.coin);
}

/** Latest prices. Pass coins to price just those; omit for every tradable market. */
export async function getMids(coins?: string[]): Promise<Record<string, number>> {
  if (SOURCE === "hl" || MOCK) {
    const all = await hl.getMids();
    if (!coins || !coins.length) return all;
    return Object.fromEntries(coins.filter((c) => all[c] != null).map((c) => [c, all[c]]));
  }
  return pyth.getMids(coins && coins.length ? coins : await defaultCoins());
}

export async function getCandles(coin: string, startTime: number, endTime = Date.now(), interval?: string): Promise<Candle[]> {
  if (SOURCE === "hl" || MOCK) return hl.getCandles(coin, startTime, endTime, interval);
  const iv = interval && hl.INTERVAL_MS[interval] ? interval : hl.pickInterval(endTime - startTime)[0];
  return pyth.getCandles(coin, startTime, endTime, iv);
}

/** Can this market be priced? (Used to keep un-priceable perps out of the picker.) */
export async function priceable(coins: string[]): Promise<Set<string>> {
  if (SOURCE === "hl" || MOCK) return new Set(coins);
  // What the key can actually price right now (a demo plan covers only some feeds).
  return new Set(Object.keys(await pyth.getMids(coins)));
}
