// Platform-wide numbers for /stats: every call we can reach from the recent feed and each caller's
// history, deduplicated. Read-only; nothing here writes to the store.
import "server-only";
import { callers, getMany, listIds, openIds, storeEnabled, type Stored } from "./store";

export interface PlatformStats {
  calls: number;
  viaX: number;
  callers: number;
  tails: number;
  fades: number;
  real: number;
  open: number;
  settled: number;
  wins: number;
  winRate: number | null;
  avgLeverage: number | null;
  markets: { coin: string; n: number }[];
  latest: Stored[];
}

const EMPTY: PlatformStats = { calls: 0, viaX: 0, callers: 0, tails: 0, fades: 0, real: 0, open: 0, settled: 0, wins: 0, winRate: null, avgLeverage: null, markets: [], latest: [] };

export async function loadPlatformStats(): Promise<PlatformStats> {
  if (!storeEnabled()) return EMPTY;
  const handles = await callers();
  const lists = await Promise.all([listIds("recent", 200), ...handles.map((h) => listIds(`by:${h}`, 1000))]);
  const ids = [...new Set(lists.flat())];
  const rows: Stored[] = [];
  for (let i = 0; i < ids.length; i += 200) rows.push(...(await getMany(ids.slice(i, i + 200))));

  const settled = rows.filter((r) => r.closed);
  const wins = settled.filter((r) => (r.closed?.pnlPct ?? 0) > 0).length;
  const byCoin = new Map<string, number>();
  for (const r of rows) byCoin.set(r.position.c, (byCoin.get(r.position.c) ?? 0) + 1);
  const lev = rows.map((r) => r.position.l).filter((n) => Number.isFinite(n) && n > 0);

  return {
    calls: rows.length,
    viaX: rows.filter((r) => r.position.src === "x").length,
    callers: handles.length,
    tails: rows.filter((r) => r.position.tl && !r.position.fd).length,
    fades: rows.filter((r) => r.position.tl && r.position.fd).length,
    real: rows.filter((r) => r.position.rx).length,
    open: (await openIds()).length,
    settled: settled.length,
    wins,
    winRate: settled.length ? wins / settled.length : null,
    avgLeverage: lev.length ? lev.reduce((a, b) => a + b, 0) / lev.length : null,
    markets: [...byCoin].map(([coin, n]) => ({ coin, n })).sort((a, b) => b.n - a.n).slice(0, 6),
    latest: settled.sort((a, b) => (b.closed!.exitTime - a.closed!.exitTime)).slice(0, 10),
  };
}
