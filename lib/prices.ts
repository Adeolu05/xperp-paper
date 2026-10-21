// The one place the app gets prices that matter: entries, outcomes, closes, share images, charts.
// Source: Pyth Lazer feeds that MagicBlock writes to its Solana rollup, read live over one websocket
// (./oracle.ts). Candles are our own recording of those ticks (./candles.ts), so settlement, charts and
// entries all come from the same feed.
import "server-only";
import { TRADABLE, feedFor, scaled } from "./magicblock.ts";
import { DAY, INTERVAL_MS, MINUTE, QUARTER, bucket, pickInterval } from "./bars.ts";
import { HISTORY_1M_MS, loadBars } from "./candles";
import { fetchLatest, oracle, STALE_MS } from "./oracle";
import { cached } from "./cache";
import { maxLeverage, type Candle } from "./position";
import type { MarketStat } from "./markets";

export const SOURCE_NAME = "Pyth";
export { pickInterval, INTERVAL_MS };

/** Latest prices. Pass coins to price just those; omit for every market. Coins without a fresh feed are left out. */
export async function getMids(coins?: string[]): Promise<Record<string, number>> {
  const o = oracle();
  const want = coins && coins.length ? coins : TRADABLE.map((f) => f.coin);
  const out: Record<string, number> = {};
  if (o.live()) {
    for (const c of want) { const f = feedFor(c); const p = f && o.fresh(f.feed.coin); if (p) out[c] = scaled(p, f.mult); }
    return out;
  }
  // Websocket down or still connecting: read the accounts directly.
  const all = await cached("mb:http", 1_000, () => fetchLatest(TRADABLE));
  const now = Date.now();
  for (const c of want) {
    const f = feedFor(c);
    const d = f && all.get(f.feed.coin);
    if (f && d && now - d.pub <= STALE_MS) out[c] = scaled(d.price, f.mult);
  }
  return out;
}

/**
 * OHLC candles, oldest first. 1-minute bars cover the last 8 days; older ranges and wide intervals
 * come from 15-minute bars. Bars this server hasn't written yet are merged in.
 */
export async function getCandles(coin: string, startTime: number, endTime = Date.now(), interval?: string): Promise<Candle[]> {
  const f = feedFor(coin);
  if (!f) throw new Error(`no price feed for ${coin}`);
  const iv = interval && INTERVAL_MS[interval] ? interval : pickInterval(endTime - startTime)[0];
  const ivMs = INTERVAL_MS[iv];
  const fine = ivMs < QUARTER && (iv === "1m" || startTime >= Date.now() - HISTORY_1M_MS);
  const res = fine ? MINUTE : QUARTER;
  const from = Math.floor(startTime / res) * res;
  const stored = await loadBars(f.feed.coin, fine ? "1m" : "15m", from, endTime);
  const mem = oracle().book.range(f.feed.coin, from, endTime);
  return bucket([...stored, ...mem], Math.max(ivMs, res)).map((b) => ({ t: b.t, o: scaled(b.o, f.mult), h: scaled(b.h, f.mult), l: scaled(b.l, f.mult), c: scaled(b.c, f.mult) }));
}

/** Can this market be priced right now? (Keeps dead feeds out of the picker.) */
export async function priceable(coins: string[]): Promise<Set<string>> {
  return new Set(Object.keys(await getMids(coins)));
}

// Picker order: the majors, then MagicBlock's own list order.
const FIRST = ["BTC", "ETH", "SOL", "HYPE", "XRP", "DOGE", "BNB", "SUI", "JUP", "BONK", "WIF", "PEPE", "TRUMP", "FARTCOIN"];
const rank = (c: string) => { const i = FIRST.indexOf(c); return i < 0 ? FIRST.length + TRADABLE.findIndex((f) => f.coin === c) : i; };

/** Every market with a live price, with 24h change, high and low from our own 15-minute bars. */
export async function getMarketStats(): Promise<MarketStat[]> {
  const mids = await getMids();
  const now = Date.now();
  const coins = Object.keys(mids).sort((a, b) => rank(a) - rank(b));
  const book = oracle().book;
  return Promise.all(coins.map(async (coin) => {
    const stored = await loadBars(coin, "15m", now - DAY, now).catch(() => []);
    const bars = bucket([...stored, ...book.range(coin, now - DAY, now)], QUARTER);
    const day = bars.length > 0 && bars[0].t <= now - DAY + 2 * QUARTER; // a full day recorded
    const mark = mids[coin];
    return {
      coin,
      mark,
      change24h: day ? (mark - bars[0].o) / bars[0].o : null,
      high24h: day ? Math.max(...bars.map((b) => b.h)) : null,
      low24h: day ? Math.min(...bars.map((b) => b.l)) : null,
      maxLeverage: maxLeverage(coin),
    };
  }));
}
