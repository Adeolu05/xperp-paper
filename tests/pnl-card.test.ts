import { test } from "node:test";
import assert from "node:assert/strict";
import { ART_BOX, ART_VARIANTS, artFor, closedCall, H, heldText, moodOf, pctText, priceText, renderPnlCard, usdText, W } from "../lib/pnl-card.ts";
import { read } from "../lib/og-core.ts";
import type { Position } from "../lib/position.ts";

// Real calls from production's feed: a 1000x BTC long that hit its target, and a 1000x SOL short liquidated a minute in.
const win: Position = { v: 1, c: "BTC", s: 1, l: 1000, m: 100, e: 80467.07548623, t: 80672.82660903108, x: null, ts: 1792944362479, by: "YordanSOL", src: "x", n: "a7fcQ9s" };
const liq: Position = { v: 1, c: "SOL", s: -1, l: 1000, m: 100, e: 103.98538442, t: null, x: null, ts: 1792686744662, by: "AceOfCatz", src: "x", n: "nrE_-LY" };
const winCall = closedCall(win, { status: "tp", exitPrice: 80672.82660903108, exitTime: 1792947300000, pnlPct: 199.99999999998772 });
const liqCall = closedCall(liq, { status: "liq", exitPrice: 104.08936980441999, exitTime: 1792686780000, pnlPct: -100 });

test("closedCall: stored pnl wins, dollars follow from margin", () => {
  assert.equal(winCall.pnlUsd.toFixed(2), "200.00");
  assert.equal(liqCall.pnlUsd, -100);
  assert.equal(winCall.by, "YordanSOL");
  // Without a stored pnl it is computed from the exit: 10x long, -0.9856% move.
  const loss = closedCall({ ...win, l: 10, e: 81790.63358112, t: null, x: 80984.495, by: undefined }, { status: "sl", exitPrice: 80984.495, exitTime: 1 });
  assert.equal(loss.pnlPct.toFixed(2), "-9.86");
});

test("mood: liquidation, else the sign of the pnl", () => {
  assert.equal(moodOf(winCall), "win");
  assert.equal(moodOf(liqCall), "liq");
  assert.equal(moodOf({ status: "sl", pnlPct: -9.86 }), "loss");
  assert.equal(moodOf({ status: "sl", pnlPct: 0.5 }), "win"); // a trailed stop can lock in profit
  assert.equal(moodOf({ status: "closed", pnlPct: -0.01 }), "loss");
});

test("text: signs, decimals, prices, held time", () => {
  assert.equal(pctText(winCall), "+200.00%");
  assert.equal(pctText(liqCall), "−100%");
  assert.equal(pctText({ status: "tp", pnlPct: 10862.4 }), "+10,862%");
  assert.equal(pctText({ status: "closed", pnlPct: 0 }), "0.00%");
  assert.equal(usdText(-9.856), "−$9.86");
  assert.equal(usdText(10862.4), "+$10,862.40");
  assert.equal(priceText(80672.82660903108), "80,672.83");
  assert.equal(priceText(104.08936980441999), "104.09");
  assert.equal(priceText(1.234567), "1.2346");
  assert.equal(priceText(0.00001234), "0.00001234");
  assert.equal(heldText(36_000), "1m");
  assert.equal(heldText(49 * 60_000), "49m");
  assert.equal(heldText(127 * 60_000), "2h 7m");
  assert.equal(heldText(6 * 3_600_000), "6h");
  assert.equal(heldText(77 * 3_600_000), "3d 5h");
});

test("artFor: a piece for the mood, stable per id, every piece in use", () => {
  assert.equal(artFor("bNKZEJs", "win"), artFor("bNKZEJs", "win"));
  const ids = [..."abcdefghijklmnopqrstuvwxyz"];
  for (const mood of ["win", "loss", "liq"] as const) {
    const seen = new Set(ids.map((id) => artFor(id, mood)));
    assert.deepEqual([...seen].sort(), Array.from({ length: ART_VARIANTS[mood] }, (_, i) => i + 1), mood);
  }
});

test("art: every piece of every mood is there at the box size", () => {
  for (const mood of ["win", "loss", "liq"] as const) for (let n = 1; n <= ART_VARIANTS[mood]; n++) {
    const f = `moon-${mood}-${n}.jpg`;
    const b = read("assets", "pnl", f);
    assert.ok(b, `${f} missing`);
    // JPEG SOF0/SOF2 frame header holds height then width.
    let i = 2, size: [number, number] | null = null;
    while (i < b.length) {
      const marker = b[i + 1], len = b.readUInt16BE(i + 2);
      if (marker === 0xc0 || marker === 0xc2) { size = [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; break; }
      i += 2 + len;
    }
    assert.deepEqual(size, ART_BOX, `${f} size`);
  }
});

test("renderPnlCard: a 1200x800 PNG for every mood and piece of art", async () => {
  const loss = { ...winCall, status: "sl" as const, pnlPct: -9.86, pnlUsd: -9.86, by: undefined };
  for (const c of [winCall, loss, liqCall]) for (let n = 1; n <= ART_VARIANTS[moodOf(c)]; n++) {
    const png = await renderPnlCard(c, n);
    assert.equal(png.subarray(1, 4).toString("latin1"), "PNG", `${moodOf(c)} ${n}`);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [W, H]);
    assert.ok(png.length > 50_000, `${moodOf(c)} ${n} looks empty (${png.length} bytes)`); // the art alone is bigger
  }
});
