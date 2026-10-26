// Jupiter's hourly borrow rates, which every new paper call keeps from its open (Position.br).
// perps-api.jup.ag/v2/pool-info quotes them per market in % per hour, rounded to four places: on 2026-10-26 SOL longs
// paid 0.0016, ETH 0.0013, BTC 0.0014, and shorts 0.0007 on all three (shorts borrow USDC, so they share one rate).
// These match the borrow on real closes measured on-chain the day before. Coins Jupiter doesn't list borrow at the
// highest of the three, so holding a call on them never costs less than on a coin with a real market. When Jupiter
// can't be read, the rates above stand in.
import "server-only";
import { cached } from "./cache";
import type { Side } from "./position";

const MINTS: Record<string, string> = {
  SOL: "So11111111111111111111111111111111111111112",
  ETH: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs",
  BTC: "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh",
};
type Rates = { long: number; short: number }; // % per hour
const QUOTED: Record<string, Rates> = { SOL: { long: 0.0016, short: 0.0007 }, ETH: { long: 0.0013, short: 0.0007 }, BTC: { long: 0.0014, short: 0.0007 } };

async function poolRates(mint: string): Promise<Rates> {
  const res = await fetch(`https://perps-api.jup.ag/v2/pool-info?mint=${mint}`, { cache: "no-store", signal: AbortSignal.timeout(3000) });
  const j = (await res.json()) as { longBorrowRatePercent?: string; shortBorrowRatePercent?: string };
  const long = Number(j.longBorrowRatePercent), short = Number(j.shortBorrowRatePercent);
  if (!res.ok || !(long >= 0) || !(short >= 0)) throw new Error(`pool-info ${res.status}`);
  return { long, short };
}

const allRates = () =>
  cached("jup-borrow", 5 * 60_000, async () =>
    Object.fromEntries(await Promise.all(Object.entries(MINTS).map(async ([c, mint]) => [c, await poolRates(mint).catch(() => QUOTED[c])] as const))),
  ).catch(() => QUOTED);

/** The hourly borrow rate, as a fraction of size, a call on `coin` opened now pays. */
export async function borrowRate(coin: string, side: Side): Promise<number> {
  const all = await allRates();
  const key = side === 1 ? "long" : "short";
  const pct = all[coin.toUpperCase()]?.[key] ?? Math.max(...Object.values(all).map((r) => r[key]));
  return pct / 100;
}
