// Builds public/sign/font.json: the glyphs of the landing sign in three.js typeface format, cut from
// a Google Font (Bricolage Grotesque ExtraBold, the headline face). Only the letters the sign uses
// ship, so the file stays a few KB.
// Run: node scripts/build-sign-font.mjs [text] [family] [axes]   (axes as Google Fonts writes them)
import fs from "node:fs";
import opentype from "opentype.js";

const [text = "xperp", family = "Bricolage Grotesque", axes = "opsz,wght@96,800"] = process.argv.slice(2);
const wght = axes.split("@")[1].split(",")[axes.split("@")[0].split(",").indexOf("wght")] ?? "400";
const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${family.replace(/ /g, "+")}:${axes}`)).text();
const url = css.match(/url\((https:[^)]+\.ttf)\)/)?.[1];
if (!url) throw new Error("No TTF in the Google Fonts response");
const font = opentype.parse(await (await fetch(url)).arrayBuffer());

// Same conversion as facetype.js, which three's FontLoader expects: resolution 1000, y up,
// "q"/"b" curves written end point first, then control points.
const scale = (1000 * 100) / ((font.unitsPerEm || 2048) * 72);
const r = (n) => Math.round(n * scale);
const glyphs = {};
for (const ch of new Set(text)) {
  const g = font.charToGlyph(ch);
  let o = "";
  for (const c of g.path.commands) {
    const type = c.type === "C" ? "b" : c.type.toLowerCase();
    o += type + " ";
    if (c.x !== undefined) o += `${r(c.x)} ${r(c.y)} `;
    if (c.x1 !== undefined) o += `${r(c.x1)} ${r(c.y1)} `;
    if (c.x2 !== undefined) o += `${r(c.x2)} ${r(c.y2)} `;
  }
  glyphs[ch] = { ha: r(g.advanceWidth), x_min: r(g.xMin ?? 0), x_max: r(g.xMax ?? 0), o };
}
const out = {
  glyphs,
  familyName: family,
  ascender: r(font.ascender),
  descender: r(font.descender),
  underlinePosition: r(font.tables.post.underlinePosition),
  underlineThickness: r(font.tables.post.underlineThickness),
  boundingBox: { xMin: r(font.tables.head.xMin), yMin: r(font.tables.head.yMin), xMax: r(font.tables.head.xMax), yMax: r(font.tables.head.yMax) },
  resolution: 1000,
  original_font_information: { format: 0, copyright: `${family}, SIL Open Font License 1.1`, fontFamily: family },
  cssFontWeight: wght,
  cssFontStyle: "normal",
};
fs.mkdirSync("public/sign", { recursive: true });
fs.writeFileSync("public/sign/font.json", JSON.stringify(out));
console.log(`public/sign/font.json: ${Object.keys(glyphs).join("")} in ${family} ${axes}, ${JSON.stringify(out).length} bytes`);
