// The contest board: every caller's calls through the bot inside the window, played out by lib/contest.ts.
import "server-only";
import { accountsCreated, callers, cmd } from "./store";
import { loadCalls } from "./profile";
import { getCandles } from "./prices";
import { isVerified, type CallRow } from "./stats";
import { cached } from "./cache";
import { CONTEST_END, CONTEST_START, MIN_ACCOUNT_DAYS, fmtMoney, inContest, oldEnough, playContest, rankContest, type Standing } from "./contest";

// The by: list keeps a caller's last 1,000 calls; read all of them so a spammer's early calls still count.
const ALL = 1000;

/** Each coin's price at the end, from the last 1-minute bar before it. Saved once the bar is final, so results never move. */
async function endPrices(coins: string[]): Promise<Record<string, number>> {
  const key = `contest:${CONTEST_START}:endpx`;
  const saved = await cmd<string | null>("GET", key).catch(() => null);
  const out: Record<string, number> = saved ? JSON.parse(saved) : {};
  const missing = coins.filter((c) => !(out[c] > 0));
  if (!missing.length) return out;
  await Promise.all(missing.map(async (c) => {
    const bars = await getCandles(c, CONTEST_END - 5 * 60_000, CONTEST_END - 1, "1m").catch(() => []);
    const last = bars.filter((b) => b.t < CONTEST_END).pop();
    if (last) out[c] = last.c;
  }));
  if (Date.now() > CONTEST_END + 3 * 60_000) await cmd("SET", key, JSON.stringify(out)).catch(() => {});
  return out;
}

export interface Board { ranked: Standing[]; young: string[]; started: boolean; over: boolean }

async function build(): Promise<Board> {
  const now = Date.now();
  const handles = await callers();
  const rowsBy = new Map<string, CallRow[]>();
  for (let i = 0; i < handles.length; i += 4) {
    await Promise.all(handles.slice(i, i + 4).map(async (h) => {
      const rows = (await loadCalls(h, ALL)).filter((r) => isVerified(r) && inContest(r.position.ts));
      if (rows.length) rowsBy.set(h, rows);
    }));
  }
  const over = now >= CONTEST_END;
  const running = [...rowsBy.values()].flat().filter((r) => !(r.status !== "open" && r.exitTime != null && r.exitTime <= CONTEST_END));
  const endPx = over ? await endPrices([...new Set(running.map((r) => r.position.c))]) : {};
  const ages = await accountsCreated([...rowsBy.keys()]);
  const standings: Standing[] = [];
  const young: string[] = [];
  for (const [h, rows] of rowsBy) {
    const name = rows[0].position.by ?? h;
    if (!oldEnough(ages[h])) young.push(name);
    else standings.push(playContest(name, rows, now, endPx));
  }
  return { ranked: rankContest(standings), young, started: now >= CONTEST_START, over };
}

export const loadContest = () => cached("contest", 15_000, build);

/** The line the bot adds to its reply for a call made during the contest. */
export async function contestNote(handle: string, callId: string): Promise<string> {
  const ages = await accountsCreated([handle]);
  if (!oldEnough(ages[handle.toLowerCase()])) return `Contest: X accounts under ${MIN_ACCOUNT_DAYS} days old can't enter.`;
  const rows = (await loadCalls(handle, ALL)).filter(isVerified);
  const s = playContest(handle, rows, Date.now());
  const mine = s.calls.find((c) => c.row.id === callId);
  if (mine) return `Contest: ${fmtMoney(mine.stake)} staked, ${fmtMoney(s.cash)} free, balance ${fmtMoney(s.balance)}.`;
  return s.out ? "Contest: you're out of money, so this call doesn't count." : "Contest: all your money is in open calls, so this one doesn't count. Close one first.";
}
