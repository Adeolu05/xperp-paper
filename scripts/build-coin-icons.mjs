// Generates public/coins/<SYMBOL>.svg for every market we price (runs as `prebuild`).
//   1. cryptocurrency-icons (CC0)   — full coin icons (mark on its own coloured disc)
//   2. @web3icons/core (MIT)        — bare branded marks, much wider coverage
// The market list is lib/mb-feeds.ts (MagicBlock's Pyth feeds). Coins in neither pack get a
// lettered badge at render time. public/coins is generated, not committed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "public", "coins");

const found = new Map();

const nm = path.join(root, "node_modules");

// 1) cryptocurrency-icons: complete coin icons.
const ciDir = path.join(nm, "cryptocurrency-icons", "svg", "color");
for (const f of fs.readdirSync(ciDir)) {
  const sym = f.replace(/\.svg$/, "").toUpperCase();
  found.set(sym, fs.readFileSync(path.join(ciDir, f), "utf8"));
}

// 2) web3icons for anything still missing. Each icon is a JS module exporting an SVG string.
const w3dir = path.join(nm, "@web3icons", "core", "dist", "svgs", "tokens", "branded");
for (const f of fs.readdirSync(w3dir)) {
  if (!f.endsWith(".svg.js")) continue;
  const sym = f.replace(/\.svg\.js$/, "").toUpperCase();
  const src = fs.readFileSync(path.join(w3dir, f), "utf8");
  const m = src.match(/'(<svg[\s\S]*?<\/svg>)(?:\\n)?'/) ?? src.match(/"(<svg[\s\S]*?<\/svg>)"/) ?? src.match(/`(<svg[\s\S]*?<\/svg>)`/);
  if (!m) continue;
  const svg = m[1].replace(/\\n/g, "\n").replace(/\\'/g, "'").replace(/ class="web3icons"/, "");
  if (!found.has(sym)) found.set(sym, svg);
}

// Feed coins, read from the generated list (plain text, so no TypeScript loader is needed).
const feeds = fs.readFileSync(path.join(root, "lib", "mb-feeds.ts"), "utf8");
const names = [...feeds.matchAll(/coin: "([^"]+)"/g)].map((m) => m[1]);

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
let n = 0;
for (const name of names) {
  const svg = found.get(name.toUpperCase());
  if (!svg) continue;
  fs.writeFileSync(path.join(out, `${name.toUpperCase()}.svg`), svg);
  n++;
}
console.log(`wrote ${n} coin icons for ${names.length} markets`);
