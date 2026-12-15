// Pure profile statistics. No server imports, so it is unit-testable.
import type { Position, Status } from "./position";

export interface CallRow {
  id: string;
  position: Position;
  status: Status;
  pnlPct: number | null; // live for open, final for closed
  markPrice: number | null; // current mark for open rows
  exitPrice: number | null;
  exitTime: number | null;
  tweetId: string | null;
}

export interface ProfileStats {
  handle: string;
  calls: number;
  open: number;
  closed: number;
  wins: number;
  losses: number;
  winRate: number | null;      // 0..1 over closed calls
  avgReturn: number | null;    // mean % over closed calls
  totalReturn: number | null;  // sum % over closed calls (paper, equal margin)
  best: CallRow | null;
  worst: CallRow | null;
  longs: number;
  shorts: number;
  avgLeverage: number | null;
  favouriteCoin: string | null;
  firstCall: number | null;
  lastCall: number | null;
  streak: { kind: "win" | "loss"; n: number } | null;
  verified: number;            // calls that came through the bot (src "x")
  web: number;                 // calls opened on the site with a typed handle (unverified)
  score: number | null;        // ranking: sum of closed returns, each call capped at +CAP (3 lucky 100x wicks can't buy the top)
}

export const CAP = 200;
// Tracked calls are the caller's real post, but someone else chose which ones to track, so they never rank.
export const isVerified = (r: CallRow) => r.position.src === "x" && !r.position.tk;

export function computeStats(handle: string, rows: CallRow[]): ProfileStats {
  const closed = rows.filter((r) => r.status !== "open" && r.pnlPct != null);
  const wins = closed.filter((r) => (r.pnlPct as number) > 0);
  const losses = closed.filter((r) => (r.pnlPct as number) <= 0);
  const sum = closed.reduce((a, r) => a + (r.pnlPct as number), 0);
  const byCoin = new Map<string, number>();
  for (const r of rows) byCoin.set(r.position.c, (byCoin.get(r.position.c) ?? 0) + 1);
  const fav = [...byCoin.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const sortedByPnl = [...closed].sort((a, b) => (b.pnlPct as number) - (a.pnlPct as number));
  // Streak over closed calls, newest first
  let streak: ProfileStats["streak"] = null;
  if (closed.length) {
    const kind = (closed[0].pnlPct as number) > 0 ? "win" : "loss";
    let n = 0;
    for (const r of closed) { if (((r.pnlPct as number) > 0 ? "win" : "loss") === kind) n++; else break; }
    streak = { kind, n };
  }
  const score = closed.length ? closed.reduce((a, r) => a + Math.min(r.pnlPct as number, CAP), 0) : null;
  return {
    handle,
    calls: rows.length,
    verified: rows.filter(isVerified).length,
    web: rows.filter((r) => !isVerified(r)).length,
    score,
    open: rows.length - closed.length,
    closed: closed.length,
    wins: wins.length,
    losses: losses.length,
    winRate: closed.length ? wins.length / closed.length : null,
    avgReturn: closed.length ? sum / closed.length : null,
    totalReturn: closed.length ? sum : null,
    best: sortedByPnl[0] ?? null,
    worst: sortedByPnl[sortedByPnl.length - 1] ?? null,
    longs: rows.filter((r) => r.position.s === 1).length,
    shorts: rows.filter((r) => r.position.s === -1).length,
    avgLeverage: rows.length ? rows.reduce((a, r) => a + r.position.l, 0) / rows.length : null,
    favouriteCoin: fav,
    firstCall: rows.length ? rows[rows.length - 1].position.ts : null,
    lastCall: rows.length ? rows[0].position.ts : null,
    streak,
  };
}
