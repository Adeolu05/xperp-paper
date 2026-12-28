// Caller profile: every call by a handle, with outcomes settled and stats computed.
import "server-only";
import { getMany, listIds, updatePosition, type Stored } from "./store";
import { getAutopsy } from "./autopsies";
import { computeOutcome, shouldPersistScan } from "./outcome";
import { pnlPct } from "./position";

export type { CallRow, ProfileStats } from "./stats";
export { computeStats } from "./stats";
import type { CallRow } from "./stats";

/**
 * Load a caller's positions, settle any that have closed since we last looked
 * (persisting the result), and return rows newest-first.
 */
export async function loadCalls(handle: string, limit = 200): Promise<CallRow[]> {
  const ids = await listIds(`by:${handle.toLowerCase()}`, limit);
  const stored = await getMany(ids);
  const rows: CallRow[] = [];
  // Settle open ones in small parallel batches so a big profile doesn't hammer the feed.
  const open = stored.filter((s) => !s.closed);
  for (let i = 0; i < open.length; i += 6) {
    await Promise.all(open.slice(i, i + 6).map(async (s) => {
      try {
        const { outcome, pnlPct: live, price, scanned } = await computeOutcome(s.position, s.scanned);
        if (outcome.status !== "open") {
          s.closed = { status: outcome.status, exitPrice: outcome.exitPrice as number, exitTime: outcome.exitTime as number, pnlPct: pnlPct(s.position, outcome.exitPrice as number, outcome.exitTime as number) };
          await updatePosition(s).catch(() => {});
          await getAutopsy(s.id, s.position, s.closed); // now, while the 1-minute prices are still there
        } else {
          if (shouldPersistScan(s.scanned, scanned, s.position.ts)) { s.scanned = scanned; await updatePosition(s).catch(() => {}); }
          (s as Stored & { _live?: number | null; _mark?: number | null })._live = live;
          (s as Stored & { _live?: number | null; _mark?: number | null })._mark = price;
        }
      } catch {}
    }));
  }
  for (const s of stored) {
    const live = (s as Stored & { _live?: number | null })._live ?? null;
    const mark = (s as Stored & { _mark?: number | null })._mark ?? null;
    rows.push({
      id: s.id,
      position: s.position,
      status: s.closed?.status ?? "open",
      pnlPct: s.closed ? s.closed.pnlPct : live,
      markPrice: s.closed ? null : mark,
      exitPrice: s.closed?.exitPrice ?? null,
      exitTime: s.closed?.exitTime ?? null,
      tweetId: s.tweetId ?? null,
    });
  }
  return rows.sort((a, b) => b.position.ts - a.position.ts);
}
