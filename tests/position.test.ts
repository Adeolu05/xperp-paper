import { test } from "node:test";
import assert from "node:assert/strict";
import { checkDraft, EXPIRY_MS, liqPrice, pnlPct, resolveOutcome, type Candle, type Position } from "../lib/position.ts";
import { parseCall, parseAmount } from "../lib/parse.ts";

const base: Position = { v: 1, c: "BTC", s: 1, l: 50, m: 100, e: 80000, t: 90000, x: 75000, ts: 1000, src: "web", n: "a" };

test("pnl: 50x long, +1% price = +50% return", () => {
  assert.equal(Math.round(pnlPct(base, 80800)), 50);
  assert.equal(pnlPct(base, 70000), -100); // floored at liquidation
});

test("liquidation sits below entry for longs, above for shorts", () => {
  assert.ok(liqPrice(base) < base.e && liqPrice(base) > base.e * 0.97);
  assert.ok(liqPrice({ ...base, s: -1 }) > base.e);
});

test("resolveOutcome: liquidation beats a stop placed beyond it", () => {
  // 50x long liq ~78,400; stop at 75,000 never fills
  const o = resolveOutcome(base, [{ t: 2000, o: 78000, h: 80100, l: 78000, c: 80100 }]);
  assert.equal(o.status, "liq");
});

test("resolveOutcome: TP hit first", () => {
  const p = { ...base, l: 5, x: 76000 };
  const o = resolveOutcome(p, [{ t: 2000, o: 79000, h: 85000, l: 79000, c: 85000 }, { t: 3000, o: 84000, h: 91000, l: 84000, c: 91000 }]);
  assert.equal(o.status, "tp");
  assert.equal(o.exitPrice, 90000);
});

test("resolveOutcome: stop and target in one candle -> stop wins", () => {
  const p = { ...base, l: 5, x: 76000 };
  assert.equal(resolveOutcome(p, [{ t: 2000, o: 75000, h: 91000, l: 75000, c: 91000 }]).status, "sl");
});

test("resolveOutcome ignores candles before open", () => {
  const p = { ...base, l: 5, x: 76000 };
  assert.equal(resolveOutcome(p, [{ t: 500, o: 1, h: 99000, l: 1, c: 99000 }]).status, "open");
});

test("checkDraft rejects TP on wrong side and warns on stop past liq", () => {
  const bad = checkDraft({ coin: "BTC", side: 1, leverage: 10, margin: 100, tp: 70000, sl: null }, 80000);
  assert.ok(bad.errors[0].includes("Take profit"));
  const warn = checkDraft({ coin: "BTC", side: 1, leverage: 50, margin: 100, tp: 90000, sl: 75000 }, 80000);
  assert.equal(warn.errors.length, 0);
  assert.ok(warn.warnings[0].includes("liquidation"));
});

test("parseAmount handles k/m and $", () => {
  assert.equal(parseAmount("90k"), 90000);
  assert.equal(parseAmount("$1.2M"), 1200000);
  assert.equal(parseAmount("0.15"), 0.15);
  assert.equal(parseAmount("abc"), null);
});

test("parseCall: Cøøn's example", () => {
  const r = parseCall("@xPerpBot Open 50x long on btc tp 90k sl 75k");
  assert.deepEqual(r, { coin: "BTC", side: 1, leverage: 50, tp: 90000, sl: 75000 });
});

test("parseCall: variations", () => {
  assert.deepEqual(parseCall("short $ETH 20x stop 4100 target 3500"), { coin: "ETH", side: -1, leverage: 20, tp: 3500, sl: 4100 });
  assert.deepEqual(parseCall("long sol x10 tp: 300"), { coin: "SOL", side: 1, leverage: 10, tp: 300, sl: null });
  assert.deepEqual(parseCall("@xPerpBot bitcoin long"), { coin: "BTC", side: 1, leverage: 1, tp: null, sl: null });
  assert.ok("error" in parseCall("@xPerpBot gm"));
});

test("resolveOutcome: a call with no levels settles at the first candle past expiry", () => {
  const p: Position = { v: 1, c: "BTC", s: 1, l: 2, m: 100, e: 100, t: null, x: null, ts: 0, src: "web", n: "n" };
  const day = 24 * 60 * 60 * 1000;
  const candles: Candle[] = [1, 2, 3, 6, 7.5].map((d) => ({ t: d * day, o: 101 + d, h: 102 + d, l: 100 + d, c: 101.5 + d }));
  const o = resolveOutcome(p, candles);
  assert.equal(o.status, "closed");
  assert.equal(o.exitPrice, 101 + 7.5);
  assert.equal(o.exitTime, EXPIRY_MS);
  assert.equal(resolveOutcome(p, candles.slice(0, 4)).status, "open");
});
