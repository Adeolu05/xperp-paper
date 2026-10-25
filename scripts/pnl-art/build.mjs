// Crop Codex's art (scripts/pnl-art/gen.sh) to the box the PnL card draws it in, as JPEG:
//   node scripts/pnl-art/build.mjs <dir with moon-win-1.png, moon-liq-2.png ...>
// moon-<mood>-<n>.png becomes assets/pnl/moon-<mood>-<n>.jpg. The box matches ART_BOX in
// lib/pnl-card.ts. sharp ships with next.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const [w, h] = [560, 728];
const src = process.argv[2];
if (!src) { console.error("usage: node scripts/pnl-art/build.mjs <dir>"); process.exit(1); }
const out = path.join(process.cwd(), "assets", "pnl");
fs.mkdirSync(out, { recursive: true });
for (const name of fs.readdirSync(src).sort()) {
  const m = name.match(/^moon-(win|loss|liq)-(\d+)\.png$/);
  if (!m) continue;
  const [, mood, n] = m;
  const dest = path.join(out, `moon-${mood}-${n}.jpg`);
  await sharp(path.join(src, name)).resize(w, h, { fit: "cover", position: "centre" }).jpeg({ quality: 86, mozjpeg: true }).toFile(dest);
  console.log(`${dest} ${w}x${h} ${Math.round(fs.statSync(dest).size / 1024)}KB`);
}
