import { test } from "node:test";
import assert from "node:assert/strict";
import { checkDraft, EXPIRY_MS, leverageSteps, liqPrice, maxLeverage, pnlPct, pnlUsd, priceForReturn, resolveOutcome, type Candle, type Position } from "../lib/position.ts";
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
  assert.deepEqual(r, { coin: "BTC", side: 1, leverage: 50, tp: 90000, sl: 75000, tpPct: null, slPct: null });
});

test("parseCall: variations", () => {
  assert.deepEqual(parseCall("short $ETH 20x stop 4100 target 3500"), { coin: "ETH", side: -1, leverage: 20, tp: 3500, sl: 4100, tpPct: null, slPct: null });
  assert.deepEqual(parseCall("long sol x10 tp: 300"), { coin: "SOL", side: 1, leverage: 10, tp: 300, sl: null, tpPct: null, slPct: null });
  assert.deepEqual(parseCall("@xPerpBot bitcoin long"), { coin: "BTC", side: 1, leverage: 1, tp: null, sl: null, tpPct: null, slPct: null });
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

test("leverage caps follow Jupiter: Perps to 250x, YOLO 500x to 1,000x in 100x steps, Beta 20x", () => {
  const lev = (coin: string, leverage: number) => checkDraft({ coin, side: 1, leverage, margin: 100, tp: null, sl: null }, 80000).errors;
  for (const l of [1, 2.5, 250, 500, 700, 1000]) assert.deepEqual(lev("BTC", l), [], `BTC ${l}x`);
  for (const l of [251, 300, 499, 550, 1100]) assert.ok(lev("BTC", l)[0]?.includes("500x to 1,000x"), `BTC ${l}x`);
  assert.deepEqual(lev("HYPE", 20), []);
  assert.ok(lev("HYPE", 21)[0]?.includes("1x to 20x"));
  assert.deepEqual(lev("XRP", 100), []);
  assert.ok(lev("XRP", 101).length);
  assert.equal(maxLeverage("sol"), 1000);
  assert.deepEqual(leverageSteps("ETH").slice(-7), [250, 500, 600, 700, 800, 900, 1000]);
});

test("high leverage no longer liquidates at entry: 250x keeps a gap, YOLO busts at one leverage-th", () => {
  const p = { ...base, ts: Date.now(), x: null };
  for (const l of [100, 200, 250]) assert.ok(liqPrice({ ...p, l }) < p.e, `${l}x long`);
  assert.equal(liqPrice({ ...p, l: 1000 }), 80000 * 0.999);
  assert.equal(liqPrice({ ...p, s: -1, l: 500 }), 80000 * 1.002);
  // Positions opened under the old rules keep their 0.5% margin.
  assert.equal(liqPrice({ ...p, l: 50, ts: 1000 }), 80000 * (1 - 1 / 50 + 0.005));
});

// Jupiter's docs work these with a $0.10 close fee; the live fee (20 ppm) is $0.20 on a $10,000 position, so each is $0.10 lower.
test("YOLO payout matches Jupiter's worked examples (10 JupUSD at 1,000x) at the live close fee", () => {
  const p = { s: 1 as const, e: 100, l: 1000, m: 10 };
  const usd = (move: number) => Math.round(pnlUsd(p, 100 * (1 + move)) * 100) / 100;
  assert.equal(usd(0.00002), -0.2); // inside the deadband: only the close fee
  assert.equal(usd(0.0001), -0.04);
  assert.equal(usd(0.0005), 2.5);
  assert.equal(usd(0.001), 6.56);
  assert.equal(usd(0.002), 15.15);
  assert.equal(usd(0.01), 85.48);
  assert.equal(pnlPct(p, 99.9), -100); // the bust price takes all the collateral
  assert.equal(Math.round(pnlPct({ ...p, l: 250 }, 101) * 100) / 100, 250); // below YOLO, linear as before
});

test("parseCall reads 1,000x", () => {
  const r = parseCall("long btc 1,000x tp 90k");
  assert.ok(!("error" in r) && r.leverage === 1000);
});

test("liquidation takes all the collateral under Jupiter's rules; older positions keep their reading", () => {
  const now = { ...base, l: 100, ts: Date.now() };
  assert.equal(pnlPct(now, liqPrice(now)), -100);
  assert.ok(pnlPct(now, liqPrice(now) * 1.0001) > -100);
  const old = { ...base, l: 50, ts: 1000 };
  assert.equal(Math.round(pnlPct(old, liqPrice(old))), -75);
});

test("priceForReturn undoes pnlPct, YOLO curve and fees included", () => {
  const cases: [1 | -1, number, number][] = [[1, 20, 150], [-1, 20, 50], [1, 20, -50], [-1, 100, -50], [1, 1000, 200], [-1, 500, 100], [1, 1000, -50], [-1, 1000, -30]];
  for (const [s, l, pct] of cases) {
    const p = { s, e: 100, l, ts: Date.now() };
    const px = priceForReturn(p, pct);
    assert.ok(px != null && Math.abs(pnlPct(p, px) - pct) < 1e-6, `${s === 1 ? "long" : "short"} ${l}x ${pct}%`);
  }
  // Tripling at 1,000x takes about a 0.256% move: YOLO pays less than the straight-line 0.2%.
  assert.ok(Math.abs(priceForReturn({ s: 1, e: 100, l: 1000 }, 200)! - 100.2557) < 0.001);
  // A 1x short makes at most +100%.
  assert.equal(priceForReturn({ s: -1, e: 100, l: 1 }, 200), null);
});
