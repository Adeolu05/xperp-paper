// The 36-hour contest. Your first call at the bot inside the window puts you in with $1,000 paper, every
// call stakes $100 of it, and the three biggest balances at the end win the prizes. Pure, so it is unit-testable.
import { pnlPct } from "./position.ts";
import type { CallRow } from "./stats.ts";

const fromEnv = (v: string | undefined) => { const n = Number(v) || Date.parse(v ?? ""); return Number.isFinite(n) && n > 0 ? n : null; };
// CONTEST_START (ms or an ISO time) moves the window without a code change.
export const CONTEST_START = fromEnv(typeof process !== "undefined" ? process.env.CONTEST_START : undefined) ?? Date.UTC(2026, 9, 22, 18, 0);
export const CONTEST_HOURS = 36;
export const CONTEST_END = CONTEST_START + CONTEST_HOURS * 3_600_000;
export const BANKROLL = 1000;
export const STAKE = 100;
export const PRIZES = [50, 30, 20];
/** X accounts made less than this long before the start can't enter: a fresh handle would be a fresh $1,000. */
export const MIN_ACCOUNT_DAYS = 30;

export const inContest = (ts: number) => ts >= CONTEST_START && ts < CONTEST_END;
export const oldEnough = (created: number | null | undefined) => created == null || created <= CONTEST_START - MIN_ACCOUNT_DAYS * 86_400_000;

export interface ContestCall { row: CallRow; stake: number; pct: number; settled: boolean }

export interface Standing {
  handle: string;
  balance: number;       // free cash plus the calls still running, at the mark (at the end price once it's over)
  cash: number;          // free to stake on the next call
  calls: ContestCall[];  // calls that had money behind them, oldest first
  skipped: string[];     // ids of calls made with nothing free
  open: number;
  best: ContestCall | null;
  out: boolean;          // nothing free and nothing running: no more calls can count
  first: number;         // time of the first counted call, the tiebreak
}

/** Below this much free, a call doesn't count. */
export const MIN_STAKE = 1;
const back = (stake: number, pct: number) => stake * (1 + pct / 100); // what a stake is worth at this return; 0 when liquidated
const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * Plays a caller's calls in order. Each call stakes $100, or all that's free if that's less: the bankroll, plus what
 * settled calls paid back, less the stake of every counted call still running. Under $1 free, the call doesn't count.
 * `cutoff` is now while the contest runs and its end after; calls still running at the end are priced from `endPx`
 * (coin -> price at the end).
 */
export function playContest(handle: string, rows: CallRow[], cutoff: number, endPx: Record<string, number> = {}): Standing {
  const over = cutoff >= CONTEST_END;
  const at = Math.min(cutoff, CONTEST_END); // a call that settles after the end counts at the end price, not its later result
  const mine = rows.filter((r) => inContest(r.position.ts) && r.position.ts <= at).sort((a, b) => a.position.ts - b.position.ts);
  const settledBy = (r: CallRow, t: number) => r.status !== "open" && r.exitTime != null && r.exitTime <= t && r.pnlPct != null;
  const freeAt = (counted: { row: CallRow; stake: number }[], t: number) =>
    BANKROLL + counted.reduce((a, c) => a - c.stake + (settledBy(c.row, t) ? back(c.stake, c.row.pnlPct as number) : 0), 0);
  const counted: { row: CallRow; stake: number }[] = [];
  const skipped: string[] = [];
  for (const r of mine) {
    const free = cents(freeAt(counted, r.position.ts));
    if (free >= MIN_STAKE) counted.push({ row: r, stake: Math.min(STAKE, free) }); else skipped.push(r.id);
  }
  const calls: ContestCall[] = counted.map(({ row: r, stake }) => {
    if (settledBy(r, at)) return { row: r, stake, pct: r.pnlPct as number, settled: true };
    const px = over ? endPx[r.position.c] : undefined;
    return { row: r, stake, pct: px ? pnlPct(r.position, px, at) : r.pnlPct ?? 0, settled: false };
  });
  const cash = freeAt(counted, at);
  const running = calls.filter((c) => !c.settled);
  const balance = cash + running.reduce((a, c) => a + back(c.stake, c.pct), 0);
  const best = calls.reduce<ContestCall | null>((b, c) => (!b || c.pct > b.pct ? c : b), null);
  return {
    handle,
    balance: cents(balance),
    cash: cents(cash),
    calls,
    skipped,
    open: running.length,
    best,
    out: running.length === 0 && cents(cash) < MIN_STAKE,
    first: calls[0]?.row.position.ts ?? Infinity,
  };
}

/** Biggest balance first; on a tie, whoever got in first. Nobody without a counted call is listed. */
export const rankContest = (s: Standing[]) => s.filter((x) => x.calls.length > 0).sort((a, b) => b.balance - a.balance || a.first - b.first);

/** "$1,250", "$0", "$12.50": cents only when a small amount has them. */
export function fmtMoney(n: number): string {
  const d = n >= 100 || Math.abs(n - Math.round(n)) < 0.005 ? 0 : 2;
  return `$${n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d })}`;
}
