// Renders the PnL card once per piece of art, each on its own trade, plus a
// contact sheet (top row: the five wins; bottom row: three losses, two liquidations). Run from the repo root:
//   node --experimental-strip-types scripts/pnl-art/samples.ts [out-dir]
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { ART_VARIANTS, closedCall, renderPnlCard, W, H, type ClosedCall, type Mood } from "../../lib/pnl-card.ts";
import type { Position } from "../../lib/position.ts";

const out = process.argv[2] ?? "pnl-samples";
fs.mkdirSync(out, { recursive: true });

// Production has five target hits, three liquidations and no settled loss yet (/api/feed, 25 Oct 2026),
// so the wins and liquidations are real calls (all five hits, two of the liquidations). Of the losses, the first is a real web call settled locally
// against the candles (stop hit at 80,984.495); the ETH and DOGE calls are made up, replayed on real
// 24 Oct candles from /api/candles (ETH stopped 1.2% under entry, DOGE closed by hand an hour in).
const pos = (p: Omit<Position, "v" | "n">): Position => ({ v: 1, n: "", ...p }) as Position;
const SAMPLES: Record<Mood, ClosedCall[]> = {
  win: [
    closedCall(
      pos({ c: "BTC", s: 1, l: 1000, m: 100, e: 80467.07548623, t: 80672.82660903108, x: null, ts: 1792944362479, by: "YordanSOL", src: "x" }),
      { status: "tp", exitPrice: 80672.82660903108, exitTime: 1792947300000, pnlPct: 199.99999999998772 },
    ),
    closedCall(
      pos({ c: "BTC", s: -1, l: 100, m: 100, e: 81635.97275662, t: 81227.79289283691, x: null, ts: 1792672474270, by: "YordanSOL", src: "x" }),
      { status: "tp", exitPrice: 81227.79289283691, exitTime: 1792687620000, pnlPct: 49.999999999999304 },
    ),
    closedCall(
      pos({ c: "BTC", s: 1, l: 1000, m: 100, e: 80466.01786397, t: 80579.04878235214, x: null, ts: 1792945739118, by: "lisabeyy", src: "x" }),
      { status: "tp", exitPrice: 80579.04878235214, exitTime: 1792947120000, pnlPct: 100.0000000000032 },
    ),
    closedCall(
      pos({ c: "BTC", s: -1, l: 1000, m: 100, e: 82115.44103601, t: 81905.47510782913, x: null, ts: 1792656728928, by: "YordanSOL", src: "x" }),
      { status: "tp", exitPrice: 81905.47510782913, exitTime: 1792657860000, pnlPct: 200.00000000000333 },
    ),
    closedCall(
      pos({ c: "BTC", s: 1, l: 100, m: 100, e: 81326.80537608, t: 81733.43940296039, x: null, ts: 1792677190055, by: "YordanSOL", src: "x" }),
      { status: "tp", exitPrice: 81733.43940296039, exitTime: 1792677480000, pnlPct: 49.99999999999885 },
    ),
  ],
  loss: [
    closedCall(
      pos({ c: "BTC", s: 1, l: 10, m: 100, e: 81790.63358112, t: null, x: 80984.495, ts: 1792680177012, src: "web" }),
      { status: "sl", exitPrice: 80984.495, exitTime: 1792687800000 },
    ),
    closedCall(
      pos({ c: "ETH", s: 1, l: 25, m: 100, e: 2366.4428278, t: null, x: 2338.05, ts: 1792849984000, src: "web" }),
      { status: "sl", exitPrice: 2338.05, exitTime: 1792851360000 },
    ),
    closedCall(
      pos({ c: "DOGE", s: 1, l: 10, m: 100, e: 0.0762013, t: null, x: null, ts: 1792851607000, src: "web" }),
      { status: "closed", exitPrice: 0.07483215, exitTime: 1792855200000 },
    ),
  ],
  liq: [
    closedCall(
      pos({ c: "SOL", s: -1, l: 1000, m: 100, e: 103.98538442, t: null, x: null, ts: 1792686744662, by: "AceOfCatz", src: "x" }),
      { status: "liq", exitPrice: 104.08936980441999, exitTime: 1792686780000, pnlPct: -100 },
    ),
    closedCall(
      pos({ c: "BTC", s: -1, l: 1000, m: 100, e: 84207.30106176, t: null, x: null, ts: 1792626083988, by: "YordanSOL", src: "x" }),
      { status: "liq", exitPrice: 84291.50836282174, exitTime: 1792632000000, pnlPct: -100 },
    ),
  ],
};

const cards: { file: string; png: Buffer }[] = [];
for (const [mood, calls] of Object.entries(SAMPLES) as [Mood, ClosedCall[]][]) {
  for (let art = 1; art <= ART_VARIANTS[mood]; art++) {
    const png = await renderPnlCard(calls[art - 1], art);
    const file = path.join(out, `moon-${mood}-${art}.png`);
    fs.writeFileSync(file, png);
    console.log(file, png.length);
    cards.push({ file, png });
  }
}
const COLS = 5, TW = (W * 2) / 5, TH = (H * 2) / 5, GAP = 16;
const tiles: sharp.OverlayOptions[] = await Promise.all(cards.map(async ({ png }, i) => ({
  input: await sharp(png).resize(TW, TH).toBuffer(), left: GAP + (i % COLS) * (TW + GAP), top: GAP + Math.floor(i / COLS) * (TH + GAP),
})));
const rows = Math.ceil(cards.length / COLS);
const sheet = path.join(out, "moon-sheet.png");
await sharp({ create: { width: GAP + COLS * (TW + GAP), height: GAP + rows * (TH + GAP), channels: 3, background: "#1f1f1e" } }).composite(tiles).png().toFile(sheet);
console.log(sheet);
