// Settlement edge cases found in the audit. Each one was wrong, or untested, before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPIRY_MS, liqPrice, resolveOutcome, type Candle, type Position } from "../lib/position.ts";
import { shouldPersistScan } from "../lib/scan.ts";

const long: Position = { v: 1, c: "BTC", s: 1, l: 5, m: 100, e: 80000, t: 90000, x: 76000, ts: 1000, src: "web", n: "a" };
const short: Position = { ...long, s: -1, t: 70000, x: 84000 };
const c = (t: number, o: number, h: number, l: number, cl = o): Candle => ({ t, o, h, l, c: cl });

test("gap through the stop fills at the open, not the stop", () => {
  // Long with stop 76,000; the next candle opens at 74,000 and never trades at 76,000.
  const o = resolveOutcome(long, [c(2000, 74000, 74500, 73000)]);
  assert.equal(o.status, "sl");
  assert.equal(o.exitPrice, 74000);
  // Short with stop 84,000; opens at 86,000.
  const s = resolveOutcome(short, [c(2000, 86000, 86500, 85500)]);
  assert.equal(s.status, "sl");
  assert.equal(s.exitPrice, 86000);
});

test("gap through the target fills at the open, in the caller's favour", () => {
  const o = resolveOutcome(long, [c(2000, 92000, 93000, 91500)]);
  assert.equal(o.status, "tp");
  assert.equal(o.exitPrice, 92000);
  const s = resolveOutcome(short, [c(2000, 68000, 68500, 67000)]);
  assert.equal(s.status, "tp");
  assert.equal(s.exitPrice, 68000);
});

test("a normal touch still fills at the level", () => {
  assert.equal(resolveOutcome(long, [c(2000, 85000, 90500, 84000)]).exitPrice, 90000);
  assert.equal(resolveOutcome(long, [c(2000, 78000, 78500, 75500)]).exitPrice, 76000);
});

test("expiry settles before a level touched in the same candle", () => {
  const atExpiry = long.ts + EXPIRY_MS;
  const o = resolveOutcome(long, [c(atExpiry - 60_000, 80000, 80500, 79500), c(atExpiry, 80200, 95000, 80000)]);
  assert.equal(o.status, "closed");
  assert.equal(o.exitPrice, 80200);
  assert.equal(o.exitTime, atExpiry);
});

test("a touch one candle before expiry still counts", () => {
  const atExpiry = long.ts + EXPIRY_MS;
  const o = resolveOutcome(long, [c(atExpiry - 60_000, 80000, 90500, 79500)]);
  assert.equal(o.status, "tp");
});

test("liquidation wick then recovery is still a liquidation", () => {
  const liq = liqPrice(long, 2000);
  const o = resolveOutcome({ ...long, x: null }, [c(2000, 80000, 80100, liq - 1, 80050), c(3000, 80050, 95000, 80000)]);
  assert.equal(o.status, "liq");
  assert.equal(o.exitPrice, liq);
});

test("stop exactly at liquidation goes to liquidation", () => {
  const liq = liqPrice(long, 2000);
  const o = resolveOutcome({ ...long, x: liq }, [c(2000, 80000, 80000, liq - 10)]);
  assert.equal(o.status, "liq");
});

test("short: target below and stop above behave symmetrically", () => {
  assert.equal(resolveOutcome(short, [c(2000, 80000, 80100, 69000)]).status, "tp");
  assert.equal(resolveOutcome(short, [c(2000, 80000, 84500, 79900)]).status, "sl");
  assert.equal(resolveOutcome(short, [c(2000, 80000, 84500, 69000)]).status, "sl"); // tie: stop wins
});

test("nothing hit and no candle past expiry: still open (the live check handles it)", () => {
  assert.equal(resolveOutcome(long, [c(2000, 80000, 81000, 79000)]).status, "open");
});

test("scan watermark is persisted only when it moved enough", () => {
  assert.equal(shouldPersistScan(undefined, 1000 + 10 * 60_000, 1000), false);
  assert.equal(shouldPersistScan(undefined, 1000 + 31 * 60_000, 1000), true);
  assert.equal(shouldPersistScan(5_000_000, 5_000_000 + 29 * 60_000, 1000), false);
  assert.equal(shouldPersistScan(5_000_000, 5_000_000 + 30 * 60_000, 1000), true);
});
