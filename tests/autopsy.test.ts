import { test } from "node:test";
import assert from "node:assert/strict";
import { autopsy, autopsyLine, type Settled } from "../lib/autopsy.ts";
import { pnlPct, type Candle, type Position } from "../lib/position.ts";

const M = 60_000, T0 = Date.UTC(2026, 11, 20, 10, 0);
// Opened 20 seconds into a minute, fee-free reading (no br) so the numbers are easy to check by hand.
const long: Position = { v: 1, c: "SOL", s: 1, l: 10, m: 100, e: 100, t: 110, x: 95, ts: T0 + 20_000, src: "x", n: "a" };
const c = (i: number, h: number, l: number, cl: number): Candle => ({ t: T0 + i * M, o: cl, h, l, c: cl });
const end = (p: Position, status: Settled["status"], price: number, i: number): Settled => ({ status, exitPrice: price, exitTime: T0 + i * M, pnlPct: pnlPct(p, price, T0 + i * M) });

test("stopped after a good run: best, worst, time in profit and distance to target", () => {
  const e = end(long, "sl", 95, 4);
  const a = autopsy(long, e, [c(0, 150, 50, 100), c(1, 104, 99, 103), c(2, 108, 102, 104), c(3, 104, 96, 97), c(4, 200, 95, 95)])!;
  assert.equal(a.best.price, 108); // not 150 (before the entry could be known) and not 200 (the closing minute)
  assert.ok(Math.abs(a.best.pct - 80) < 1e-9);
  assert.equal(a.worst.price, 95);
  assert.equal(a.toTarget, 0.8);
  assert.equal(a.minutes, 3);
  assert.equal(a.gaps, 0);
  assert.ok(Math.abs(a.green! - 2 / 3) < 1e-9);
  assert.equal(autopsyLine(long, a, e), "Peaked at +80.0%, 80% of the way to target.");
});

test("a short reads the other way round", () => {
  const s: Position = { ...long, s: -1, t: 90, x: 105 };
  const e = end(s, "tp", 90, 3);
  const a = autopsy(s, e, [c(1, 104, 99, 100), c(2, 99, 92, 93)])!;
  assert.equal(a.worst.price, 104);
  assert.equal(a.best.price, 90);
  assert.equal(a.toTarget, null);
  assert.equal(autopsyLine(s, a, e), "Was down 40.0% at its worst before it hit.");
});

test("never in profit, straight to target, and closed at the top", () => {
  const down = end(long, "sl", 95, 2);
  assert.equal(autopsyLine(long, autopsy(long, down, [c(1, 100, 96, 96)])!, down), "Never in profit.");
  const up = end(long, "tp", 110, 2);
  assert.equal(autopsyLine(long, autopsy(long, up, [c(1, 105, 100, 105)])!, up), "Went straight to target.");
  const top = end(long, "closed", 105, 2);
  assert.equal(autopsyLine(long, autopsy(long, top, [c(1, 105, 100, 105)])!, top), "Closed at its best point.");
});

test("patchy or missing prices say nothing rather than something wrong", () => {
  const e = end(long, "sl", 95, 30);
  const all = Array.from({ length: 29 }, (_, i) => c(i + 1, 101, 99, 100));
  assert.equal(autopsy(long, e, []), null);
  assert.equal(autopsy(long, e, all.slice(0, 20)), null);
  assert.equal(autopsy(long, e, all.slice(0, 27))!.gaps, 2);
});

test("a call under a minute long still has its open and close", () => {
  const e: Settled = { status: "closed", exitPrice: 101, exitTime: long.ts + 30_000, pnlPct: 10 };
  const a = autopsy(long, e, [])!;
  assert.equal(a.best.pct, 10);
  assert.equal(a.green, null);
});
