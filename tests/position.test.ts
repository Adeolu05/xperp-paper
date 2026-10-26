import { test } from "node:test";
import assert from "node:assert/strict";
import { borrowOwed, checkDraft, CLOSE_FEE, EXPIRY_MS, feesUsd, leverageSteps, liqPrice, maxLeverage, OPEN_FEE, pnlPct, pnlUsd, priceForReturn, resolveOutcome, sizePerMargin, type Candle, type Position } from "../lib/position.ts";
import { parseCall, parseAmount } from "../lib/parse.ts";

const base: Position = { v: 1, c: "BTC", s: 1, l: 50, m: 100, e: 80000, t: 90000, x: 75000, ts: 1000, src: "web", n: "a" };

test("pnl: 50x long, +1% price = +50% return", () => {
  assert.equal(Math.round(pnlPct(base, 80800, 2000)), 50);
  assert.equal(pnlPct(base, 70000, 2000), -100); // floored at liquidation
});

test("liquidation sits below entry for longs, above for shorts", () => {
  assert.ok(liqPrice(base, 2000) < base.e && liqPrice(base, 2000) > base.e * 0.97);
  assert.ok(liqPrice({ ...base, s: -1 }, 2000) > base.e);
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
  for (const l of [100, 200, 250]) for (const br of [undefined, 0.000016]) assert.ok(liqPrice({ ...p, l, br }, p.ts) < p.e, `${l}x long`);
  assert.equal(liqPrice({ ...p, l: 1000 }, p.ts), 80000 * 0.999);
  assert.equal(liqPrice({ ...p, s: -1, l: 500 }, p.ts), 80000 * 1.002);
  // Positions opened under the old rules keep their 0.5% margin.
  assert.equal(liqPrice({ ...p, l: 50, ts: 1000 }, p.ts), 80000 * (1 - 1 / 50 + 0.005));
});

// Jupiter's docs work these with a $0.10 close fee; the live fee (20 ppm) is $0.20 on a $10,000 position, so each is $0.10 lower.
test("YOLO payout matches Jupiter's worked examples (10 JupUSD at 1,000x) at the live close fee", () => {
  const p = { s: 1 as const, e: 100, l: 1000, m: 10 };
  const usd = (move: number) => Math.round(pnlUsd(p, 100 * (1 + move), 0) * 100) / 100;
  assert.equal(usd(0.00002), -0.2); // inside the deadband: only the close fee
  assert.equal(usd(0.0001), -0.04);
  assert.equal(usd(0.0005), 2.5);
  assert.equal(usd(0.001), 6.56);
  assert.equal(usd(0.002), 15.15);
  assert.equal(usd(0.01), 85.48);
  assert.equal(pnlPct(p, 99.9, 0), -100); // the bust price takes all the collateral
  assert.equal(Math.round(pnlPct({ ...p, l: 250, ts: Date.now() }, 101, Date.now()) * 100) / 100, 250); // below YOLO, a call without a borrow rate stays linear
});

test("parseCall reads 1,000x", () => {
  const r = parseCall("long btc 1,000x tp 90k");
  assert.ok(!("error" in r) && r.leverage === 1000);
});

test("liquidation takes all the collateral under Jupiter's rules; older positions keep their reading", () => {
  const now = { ...base, l: 100, ts: Date.now() };
  assert.equal(pnlPct(now, liqPrice(now, now.ts), now.ts), -100);
  assert.ok(pnlPct(now, liqPrice(now, now.ts) * 1.0001, now.ts) > -100);
  const old = { ...base, l: 50, ts: 1000 };
  assert.equal(Math.round(pnlPct(old, liqPrice(old, 2000), 2000)), -75);
});

test("priceForReturn undoes pnlPct, YOLO curve and fees included", () => {
  const cases: [1 | -1, number, number][] = [[1, 20, 150], [-1, 20, 50], [1, 20, -50], [-1, 100, -50], [1, 1000, 200], [-1, 500, 100], [1, 1000, -50], [-1, 1000, -30]];
  for (const [s, l, pct] of cases) {
    for (const br of [undefined, 0.000016]) {
      const p = { s, e: 100, l, ts: Date.now(), br };
      const px = priceForReturn(p, pct);
      assert.ok(px != null && Math.abs(pnlPct(p, px, p.ts) - pct) < 1e-6, `${s === 1 ? "long" : "short"} ${l}x ${pct}% br ${br}`);
    }
  }
  // Tripling at 1,000x takes about a 0.256% move: YOLO pays less than the straight-line 0.2%.
  assert.ok(Math.abs(priceForReturn({ s: 1, e: 100, l: 1000 }, 200)! - 100.2557) < 0.001);
  // A 1x short makes at most +100%.
  assert.equal(priceForReturn({ s: -1, e: 100, l: 1 }, 200), null);
});

// Jupiter's fees, checked against Jupiter Perps on-chain on 2026-10-25.
const T = Date.UTC(2026, 9, 27);
const HOUR = 3_600_000;

test("Jupiter fees: the open fee comes out of the margin, so $100 at 10x is $993.05 of size", () => {
  assert.equal(sizePerMargin({ s: 1, e: 100, l: 10, ts: T, br: 0 }).toFixed(5), "9.93049");
  // A real 5.1x short: 1,999.6172 USDC in, $10,161.64 of size, a $7.1131 open fee.
  const size = sizePerMargin({ s: -1, e: 100, l: 5.1, ts: T, br: 0 }) * 1999.6172;
  assert.ok(Math.abs(size - 10161.64) < 0.5, String(size));
  assert.ok(Math.abs(size * OPEN_FEE - 7.1131) < 0.001);
  // Calls opened before the switch, and YOLO, keep size = leverage × margin.
  assert.equal(sizePerMargin({ s: 1, e: 100, l: 10, ts: T }), 10);
  assert.equal(sizePerMargin({ s: 1, e: 100, l: 500, ts: T, br: 0 }), 500);
});

test("Jupiter fees: a round trip costs 0.14% of size, so flat is a small loss and the move must clear it", () => {
  const p = { s: 1 as const, e: 100, l: 10, m: 100, ts: T, br: 0 };
  assert.equal(pnlUsd(p, 100, T).toFixed(2), "-1.39"); // 0.14% of $993.05
  assert.ok(Math.abs(pnlPct(p, 100.14, T)) < 1e-9);
  assert.equal(pnlPct({ ...p, s: -1 }, 99.86, T).toFixed(9), "0.000000000");
});

test("Jupiter fees match a real SOL short closed by its target", () => {
  // 10,020.93 of size from 101.776378, filled at its 101.65 trigger 18,002s later: 7.0147 close fee, 0.3669 borrow.
  const size = 10020.934756, held = 18002 * 1000, borrow = 0.366857;
  const br = borrow / size / (held / HOUR);
  const p = { s: -1 as const, e: 101.776378, l: 10, ts: T, br, m: (size * (1 + 10 * OPEN_FEE)) / 10 };
  const realized = (size * (101.776378 - 101.65)) / 101.776378 - 7.014655 - borrow; // what Jupiter paid out on top of the collateral
  assert.ok(Math.abs(pnlUsd(p, 101.65, T + held) - (realized - size * OPEN_FEE)) < 0.01);
});

test("the fees a card shows add up to what flat costs, borrow included", () => {
  const p = { s: 1 as const, e: 100, l: 10, m: 100, ts: T, br: 0.000016 };
  const f = feesUsd(p, T + 5 * HOUR)!;
  assert.equal(f.open.toFixed(2), "0.70");
  assert.equal(f.close.toFixed(2), "0.70");
  assert.equal(f.borrow.toFixed(4), (993.049 * 0.000016 * 5).toFixed(4));
  assert.ok(Math.abs(pnlUsd(p, 100, T + 5 * HOUR) + f.total) < 1e-9);
  assert.equal(feesUsd({ ...p, br: undefined }, T), null); // opened before the switch
  assert.equal(feesUsd({ ...p, l: 500 }, T), null); // YOLO
});

test("borrow builds up by the hour, stops at expiry, and walks liquidation toward the entry", () => {
  const p = { s: 1 as const, e: 100, l: 50, m: 100, ts: T, br: 0.000016 }; // SOL longs on 2026-10-26: 0.0016% an hour
  assert.equal(borrowOwed(p, T + 24 * HOUR).toFixed(6), "0.000384");
  assert.equal(borrowOwed(p, T + 30 * 24 * HOUR), borrowOwed(p, T + EXPIRY_MS));
  const day = pnlPct(p, 101, T + 24 * HOUR), hour = pnlPct(p, 101, T + HOUR);
  assert.ok(day < hour && hour < pnlPct(p, 101, T));
  assert.ok(Math.abs(hour - day - 23 * 0.000016 * sizePerMargin(p) * 100) < 1e-9);
  assert.ok(liqPrice(p, T + 24 * HOUR) > liqPrice(p, T));
  assert.ok(liqPrice({ ...p, s: -1 }, T + 24 * HOUR) < liqPrice({ ...p, s: -1 }, T));
  // Jupiter's liquidation price: entry less (collateral - close fee - borrow - size/500) × entry / size.
  const size = sizePerMargin(p) * 100, col = size / 50;
  const jup = 100 - ((col - size * CLOSE_FEE - size * borrowOwed(p, T + 24 * HOUR) - size / 500) * 100) / size;
  assert.ok(Math.abs(liqPrice(p, T + 24 * HOUR) - jup) < 1e-9);
});

test("a target set as a return pays that return less the borrow, so a later hit lands a little under", () => {
  const p: Position = { v: 1, c: "SOL", s: 1, l: 20, m: 100, e: 100, t: null, x: null, ts: T, src: "x", n: "f", br: 0.000016 };
  const tp = priceForReturn(p, 200)!;
  const o = resolveOutcome({ ...p, t: tp }, [{ t: T + 3 * HOUR, o: 100, h: tp + 1, l: 100, c: tp }]);
  assert.equal(o.status, "tp");
  const pct = pnlPct(p, o.exitPrice!, o.exitTime!);
  assert.ok(pct < 200 && pct > 199.9, String(pct));
});

test("a stop that borrow pushes past liquidation stops filling: liquidation hits first", () => {
  // 100x long, stop 0.05% above the opening liquidation price. A week of borrow moves liquidation over it.
  const p: Position = { v: 1, c: "SOL", s: 1, l: 100, m: 100, e: 100, t: null, x: null, ts: T, src: "x", n: "g", br: 0.000016 };
  const x = liqPrice(p, T) * 1.0005;
  const late = T + 6 * 24 * HOUR;
  assert.ok(liqPrice(p, late) > x);
  const o = resolveOutcome({ ...p, x }, [{ t: late, o: 100, h: 100, l: x - 0.5, c: 99 }]);
  assert.equal(o.status, "liq");
  assert.equal(resolveOutcome({ ...p, x }, [{ t: T + HOUR, o: 100, h: 100, l: x - 0.01, c: 99 }]).status, "sl");
});
