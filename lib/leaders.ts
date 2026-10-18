import "server-only";
import { callers } from "./store";
import { computeStats, loadCalls, type ProfileStats } from "./profile";

/** All callers with stats, ranked. Needs ≥ minClosed closed calls to be ranked; others listed below. */
export async function loadLeaders(minClosed = 3): Promise<{ ranked: ProfileStats[]; unranked: ProfileStats[] }> {
  const handles = await callers();
  const stats: ProfileStats[] = [];
  for (let i = 0; i < handles.length; i += 4) {
    const batch = await Promise.all(handles.slice(i, i + 4).map(async (h) => computeStats(h, await loadCalls(h, 100))));
    stats.push(...batch);
  }
  const ranked = stats.filter((s) => s.closed >= minClosed).sort((a, b) => (b.avgReturn ?? -1e9) - (a.avgReturn ?? -1e9) || (b.winRate ?? 0) - (a.winRate ?? 0));
  const unranked = stats.filter((s) => s.closed < minClosed).sort((a, b) => b.calls - a.calls);
  return { ranked, unranked };
}
