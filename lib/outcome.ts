// Server-side outcome check for a position: candles since open + live mid.
import { getCandles, getMids } from "./prices";
import { liveOutcome, pnlPct, resolveOutcome, type Outcome, type Position } from "./position";

export async function computeOutcome(p: Position): Promise<{ outcome: Outcome; price: number | null; pnlPct: number | null }> {
  const [candles, mids] = await Promise.all([getCandles(p.c, p.ts).catch(() => []), getMids([p.c]).catch(() => ({} as Record<string, number>))]);
  const price = mids[p.c] ?? null;
  let outcome = resolveOutcome(p, candles);
  if (outcome.status === "open" && price) outcome = liveOutcome(p, price);
  const ref = outcome.status === "open" ? price : (outcome.exitPrice as number);
  return { outcome, price, pnlPct: ref ? pnlPct(p, ref) : null };
}
