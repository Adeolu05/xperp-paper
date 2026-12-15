import { test } from "node:test";
import assert from "node:assert/strict";
import { computeStats, type CallRow } from "../lib/stats.ts";

const mk = (i: number, c: string, s: 1 | -1, l: number, status: CallRow["status"], pnl: number | null): CallRow => ({
  id: `id${i}`, position: { v: 1, c, s, l, m: 100, e: 100, t: null, x: null, ts: 1000 + i, src: "web", n: "n" }, status, pnlPct: pnl, markPrice: null, exitPrice: status === "open" ? null : 100, exitTime: status === "open" ? null : 2000 + i, tweetId: null,
});

test("computeStats: empty profile", () => {
  const s = computeStats("coon", []);
  assert.equal(s.calls, 0); assert.equal(s.winRate, null); assert.equal(s.best, null); assert.equal(s.streak, null);
});

test("computeStats: win rate, averages, best/worst, streak newest-first", () => {
  const rows = [
    mk(5, "BTC", 1, 50, "open", 12),       // newest, open, ignored for closed stats
    mk(4, "ETH", -1, 20, "tp", 40),
    mk(3, "BTC", 1, 10, "tp", 10),
    mk(2, "SOL", 1, 5, "sl", -25),
    mk(1, "BTC", 1, 2, "liq", -100),
  ].sort((a, b) => b.position.ts - a.position.ts);
  const s = computeStats("coon", rows);
  assert.equal(s.calls, 5); assert.equal(s.open, 1); assert.equal(s.closed, 4);
  assert.equal(s.wins, 2); assert.equal(s.losses, 2); assert.equal(s.winRate, 0.5);
  assert.equal(s.avgReturn, (40 + 10 - 25 - 100) / 4);
  assert.equal(s.best?.id, "id4"); assert.equal(s.worst?.id, "id1");
  assert.equal(s.favouriteCoin, "BTC");
  assert.deepEqual(s.streak, { kind: "win", n: 2 });
  assert.equal(s.longs, 4); assert.equal(s.shorts, 1);
});

test("computeStats: ranking score caps each call, counts verified vs web", () => {
  const rows = [
    mk(3, "BTC", 1, 100, "tp", 900),   // one lucky wick: counts as +200 toward score
    mk(2, "ETH", 1, 10, "sl", -50),
    mk(1, "SOL", 1, 5, "tp", 30),
  ];
  rows[0].position.src = "x";
  const s = computeStats("coon", rows);
  assert.equal(s.score, 200 - 50 + 30);
  assert.equal(s.totalReturn, 900 - 50 + 30);
  assert.equal(s.verified, 1); assert.equal(s.web, 2);
});

test("isVerified: bot calls rank, tracked calls and web calls don't", async () => {
  const { isVerified } = await import("../lib/stats.ts");
  const x = mk(1, "SOL", 1, 10, "tp", 50);
  x.position.src = "x";
  assert.equal(isVerified(x), true);
  assert.equal(isVerified({ ...x, position: { ...x.position, tk: "someone" } }), false);
  assert.equal(isVerified(mk(2, "SOL", 1, 10, "tp", 50)), false);
});
