// Generates public/coins/<SYMBOL>.svg for every Hyperliquid perp (runs as `prebuild`).
//   1. cryptocurrency-icons (CC0)   — full coin icons (mark on its own coloured disc)
//   2. @web3icons/core (MIT)        — bare branded marks, much wider coverage
// Only coins listed on Hyperliquid right now are written (fetched from the public API);
// if that fetch fails (offline), every icon is written. Coins in neither pack get a
// lettered badge at render time. public/coins is generated, not committed.
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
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

// Hyperliquid perp names. "kPEPE" style (1000x units) maps to the PEPE icon.
let listed = null;
try {
  const res = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "meta" }), signal: AbortSignal.timeout(8000) });
  const meta = await res.json();
  listed = meta.universe.map((u) => u.name);
} catch {
  console.log("couldn't reach Hyperliquid; writing every icon");
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
let n = 0;
const names = listed ?? [...found.keys()];
for (const name of names) {
  const base = /^k[A-Z]/.test(name) ? name.slice(1) : name;
  const svg = found.get(base.toUpperCase());
  if (!svg) continue;
  fs.writeFileSync(path.join(out, `${name.toUpperCase()}.svg`), svg);
  n++;
}
console.log(`wrote ${n} coin icons${listed ? ` for ${listed.length} Hyperliquid perps` : ""}`);
