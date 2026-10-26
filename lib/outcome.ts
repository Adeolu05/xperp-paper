// Server-side outcome check for a position.
// Settlement always uses 1-minute candles, as the rules promise. Fetching a week of them at once is
// too much for one request, so they are scanned in chunks, and the stored record remembers how far
// the scan got (`scanned`) so later checks only fetch what's new. Token-only links (no store) rescan.
import { getCandles, getMids } from "./prices";
import { EXPIRY_MS, liveOutcome, pnlPct, resolveOutcome, type Outcome, type Position } from "./position";
export { shouldPersistScan } from "./scan.ts";

const CHUNK_MS = 4000 * 60_000;  // 4000 one-minute candles per request
const MAX_CHUNKS = 4;            // per check; a 7-day call is 3 chunks from scratch

export interface OutcomeCheck { outcome: Outcome; price: number | null; pnlPct: number | null; scanned: number }

export async function computeOutcome(p: Position, scannedFrom?: number): Promise<OutcomeCheck> {
  const now = Date.now();
  const expiry = p.ts + EXPIRY_MS;
  const end = Math.min(now, expiry + 2 * 60_000); // one candle past expiry is enough to settle it
  let from = Math.max(p.ts, scannedFrom ?? p.ts);
  let scanned = from;
  let outcome: Outcome = { status: "open" };

  const midsP = getMids([p.c]).catch(() => ({} as Record<string, number>));
  for (let i = 0; i < MAX_CHUNKS && from < end && outcome.status === "open"; i++) {
    const to = Math.min(from + CHUNK_MS, end);
    const candles = await getCandles(p.c, from, to, "1m").catch(() => null);
    if (!candles) break; // store or feed error: try again next check
    if (!candles.length) {
      // Nothing recorded for this stretch (before recording began, or the recorder was down). Once it is
      // safely in the past it never fills in, so move on instead of stalling here.
      if (to > now - 2 * 60_000) break;
      scanned = Math.max(scanned, to);
      from = to;
      continue;
    }
    outcome = resolveOutcome(p, candles);
    // The last candle may still be forming, so the next scan starts from it, not after it.
    scanned = Math.max(scanned, candles[candles.length - 1].t);
    if (to >= end) break;
    from = to;
  }

  const mids = await midsP;
  const price = mids[p.c] ?? null;
  if (outcome.status === "open" && price) outcome = liveOutcome(p, price); // catches a touch between candles, and expiry with no data
  const open = outcome.status === "open";
  const ref = open ? price : (outcome.exitPrice as number);
  return { outcome, price, pnlPct: ref ? pnlPct(p, ref, open ? Date.now() : (outcome.exitTime as number)) : null, scanned };
}

