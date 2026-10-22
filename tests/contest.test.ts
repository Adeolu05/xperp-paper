import { test } from "node:test";
import assert from "node:assert/strict";
import { BANKROLL, CONTEST_END, CONTEST_START as S, oldEnough, playContest, rankContest } from "../lib/contest.ts";
import type { CallRow } from "../lib/stats.ts";

const MIN = 60_000;
// A call opened `at` minutes into the contest; settled at `exit` minutes with `pnl`, or still open at a live `pnl`.
const mk = (i: number, at: number, pnl: number | null, exit: number | null = null): CallRow => ({
  id: `id${i}`, position: { v: 1, c: "SOL", s: 1, l: 10, m: 100, e: 100, t: null, x: null, ts: S + at * MIN, src: "x", n: "n" },
  status: exit == null ? "open" : pnl === -100 ? "liq" : pnl! > 0 ? "tp" : "sl", pnlPct: pnl, markPrice: null, exitPrice: exit == null ? null : 100, exitTime: exit == null ? null : S + exit * MIN, tweetId: null,
});

test("contest: an open call is valued at the mark, a liquidation loses the stake", () => {
  const live = playContest("a", [mk(1, 1, 50)], S + 10 * MIN);
  assert.equal(live.cash, 900); assert.equal(live.balance, 1050); assert.equal(live.open, 1);
  const liq = playContest("a", [mk(1, 1, -100, 3)], S + 10 * MIN);
  assert.equal(liq.cash, 900); assert.equal(liq.balance, 900); assert.equal(liq.open, 0); assert.equal(liq.out, false);
});

test("contest: ten calls running use the whole bankroll, the eleventh doesn't count", () => {
  const rows = Array.from({ length: 11 }, (_, i) => mk(i, i + 1, 0));
  const s = playContest("a", rows, S + 60 * MIN);
  assert.equal(s.calls.length, 10); assert.deepEqual(s.skipped, ["id10"]); assert.equal(s.balance, BANKROLL);
});

test("contest: a settled win pays back stake plus profit, and that money can be staked again", () => {
  const rows = [mk(0, 1, 900, 2), ...Array.from({ length: 10 }, (_, i) => mk(i + 1, i + 3, 0))];
  const s = playContest("a", rows, S + 60 * MIN);
  assert.equal(s.calls.length, 11); assert.equal(s.skipped.length, 0);
  assert.equal(s.cash, 1000 + 900 - 1000); assert.equal(s.balance, 1900); assert.equal(s.best?.row.id, "id0");
});

test("contest: ten liquidations and you're out, later calls don't count", () => {
  const rows = [...Array.from({ length: 10 }, (_, i) => mk(i, i * 2 + 1, -100, i * 2 + 2)), mk(10, 30, 500)];
  const s = playContest("a", rows, S + 60 * MIN);
  assert.equal(s.balance, 0); assert.equal(s.out, true); assert.deepEqual(s.skipped, ["id10"]);
});

test("contest: after the end, calls still running are priced at the end price; outside the window doesn't count", () => {
  const before = { ...mk(9, -5, 300, -1) };
  const after = { ...mk(8, 36 * 60 + 1, 0) };
  const s = playContest("a", [before, mk(1, 1, 20), after], CONTEST_END + 5 * MIN, { SOL: 110 });
  assert.equal(s.calls.length, 1); assert.equal(s.calls[0].pct, 100); assert.equal(s.balance, 1100);
  // A call that settled after the end is valued at the end price too, not at its later result.
  const late = playContest("a", [mk(1, 1, -100, 36 * 60 + 30)], CONTEST_END + 60 * MIN, { SOL: 110 });
  assert.equal(late.balance, 1100);
});

test("contest: under $100 free, the next call stakes what's left", () => {
  const rows = [...Array.from({ length: 10 }, (_, i) => mk(i, i + 1, i === 0 ? -0.04 : 0, i === 0 ? 20 : null)), mk(10, 30, 0)];
  const s = playContest("a", rows, S + 60 * MIN);
  assert.equal(s.calls.length, 11); assert.equal(s.calls[10].stake, 99.96); assert.equal(s.cash, 0); assert.equal(s.out, false);
});

test("contest: ranked by balance, ties go to whoever got in first; accounts under 30 days are out", () => {
  const a = playContest("a", [mk(1, 5, 0)], S + 60 * MIN);
  const b = playContest("b", [mk(2, 2, 0)], S + 60 * MIN);
  const c = playContest("c", [mk(3, 9, 40)], S + 60 * MIN);
  const none = playContest("d", [], S + 60 * MIN);
  assert.deepEqual(rankContest([a, b, c, none]).map((s) => s.handle), ["c", "b", "a"]);
  assert.equal(oldEnough(null), true);
  assert.equal(oldEnough(S - 31 * 86_400_000), true);
  assert.equal(oldEnough(S - 2 * 86_400_000), false);
});
