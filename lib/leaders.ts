import "server-only";
import { callers } from "./store";
import { computeStats, loadCalls, type ProfileStats } from "./profile";
import { isVerified } from "./stats";

export const MIN_CLOSED = 10;

/**
 * Callers ranked on calls that came through the bot (verified handle). Web calls carry a typed
 * handle anyone could type, so they never count toward a rank. Needs ≥ minClosed closed verified
 * calls; everyone else is listed below with how far they are from ranking.
 */
export async function loadLeaders(minClosed = MIN_CLOSED): Promise<{ ranked: ProfileStats[]; unranked: ProfileStats[] }> {
  const handles = await callers();
  const stats: ProfileStats[] = [];
  for (let i = 0; i < handles.length; i += 4) {
    const batch = await Promise.all(handles.slice(i, i + 4).map(async (h) => {
      const rows = await loadCalls(h, 200);
      const s = computeStats(h, rows.filter(isVerified));
      s.web = rows.length - s.verified; // keep the web count visible even though it doesn't rank
      return s;
    }));
    stats.push(...batch);
  }
  const ranked = stats.filter((s) => s.closed >= minClosed).sort((a, b) => (b.score ?? -1e9) - (a.score ?? -1e9) || (b.winRate ?? 0) - (a.winRate ?? 0));
  const unranked = stats.filter((s) => s.closed < minClosed && (s.calls > 0 || s.web > 0)).sort((a, b) => b.closed - a.closed || b.calls - a.calls || b.web - a.web);
  return { ranked, unranked };
}
