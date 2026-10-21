// Shared helpers for coin logos and brand colours.
// Logos live at /coins/<SYMBOL>.svg (generated at build). Coins without a logo get a
// lettered badge in a colour derived from the symbol.

/** Strip the 1000x prefix older calls carry: "kPEPE" → "PEPE". */
export const baseSymbol = (coin: string) => (/^k[A-Z]/.test(coin) ? coin.slice(1) : coin).toUpperCase();

export const iconPath = (coin: string) => `/coins/${baseSymbol(coin)}.svg`;

/** Official brand colours for the coins people call most. */
const BRAND: Record<string, string> = {
  BTC: "#F7931A", ETH: "#627EEA", SOL: "#9945FF", HYPE: "#0E7C6B", XRP: "#23292F", DOGE: "#C2A633",
  SUI: "#4DA2FF", BNB: "#F0B90B", AVAX: "#E84142", LINK: "#2A5ADA", LTC: "#345D9D", ADA: "#0033AD",
  DOT: "#E6007A", TON: "#0098EA", TRX: "#EB0029", PEPE: "#3D8130", WIF: "#B07D52", TAO: "#1E1E1E",
  ARB: "#28A0F0", OP: "#FF0420", APT: "#1E1E1E", NEAR: "#00C08B", SEI: "#9B1C2E", TIA: "#7B2BF9",
  INJ: "#0082FA", JUP: "#19A97B", BONK: "#F8A61C", ENA: "#1E1E1E", ONDO: "#1A47E5", AAVE: "#9F64C6",
  UNI: "#FF007A", BCH: "#0AC18E", ZEC: "#E5A93D", TRUMP: "#C9A13B", FARTCOIN: "#5C8A2E", POPCAT: "#E85D3D",
  ATOM: "#2E3148", FIL: "#0090FF", ETC: "#3AB83A", XLM: "#14B6E7", HBAR: "#222222", MKR: "#1AAB9B",
  LDO: "#F69988", CRV: "#3465A4", PENDLE: "#1B2A4A", WLD: "#1E1E1E", PUMP: "#53D38C", VIRTUAL: "#2D9CDB",
};

function hashHue(coin: string): number {
  let h = 0;
  for (const ch of coin.toUpperCase()) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

function hslToHex(h: number, s: number, l: number): string {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return "#" + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
}

/** Stable colour per symbol so a coin's badge always looks the same. */
export function badgeColor(coin: string): string {
  return hslToHex(hashHue(coin), 55, 42);
}

/** 1–3 letters for the badge: "HYPE" → "HY", "kPEPE" → "PE". */
export function badgeText(coin: string): string {
  const base = baseSymbol(coin);
  return base.slice(0, base.length <= 3 ? base.length : 2);
}

/**
 * Brand colour for a coin: curated table first, then the most saturated mid-tone fill
 * in its logo, then the badge colour.
 */
export function brandColor(coin: string, svg?: string | null): string {
  const sym = baseSymbol(coin);
  if (BRAND[sym]) return BRAND[sym];
  if (svg) {
    let best: { hex: string; score: number } | null = null;
    for (const m of svg.matchAll(/#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)) {
      let hex = m[1];
      if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
      const r = parseInt(hex.slice(0, 2), 16) / 255, g = parseInt(hex.slice(2, 4), 16) / 255, b = parseInt(hex.slice(4, 6), 16) / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
      const s = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
      if (l < 0.18 || l > 0.72) continue;
      const score = s * (1 - Math.abs(l - 0.45));
      if (!best || score > best.score) best = { hex: `#${hex}`, score };
    }
    if (best && best.score > 0.25) return best.hex.toUpperCase();
  }
  return badgeColor(coin);
}

/** Darken a hex colour by a fraction (0–1), for gradients. */
export function shade(hex: string, amt: number): string {
  const n = hex.replace("#", "");
  const c = [0, 2, 4].map((i) => Math.round(parseInt(n.slice(i, i + 2), 16) * (1 - amt)));
  return "#" + c.map((x) => Math.max(0, x).toString(16).padStart(2, "0")).join("");
}
