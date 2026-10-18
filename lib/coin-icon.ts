// Shared helpers for coin logos. Logos live at /coins/<SYMBOL>.svg (generated at build).
// Coins without a logo get a lettered badge in a colour derived from the symbol.

export const iconPath = (coin: string) => `/coins/${coin.toUpperCase()}.svg`;

/** Stable hue per symbol so a coin's badge always looks the same. */
export function badgeColor(coin: string): string {
  let h = 0;
  for (const ch of coin.toUpperCase()) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 55% 42%)`;
}

/** 1–3 letters for the badge: "HYPE" → "HY", "kPEPE" → "PE". */
export function badgeText(coin: string): string {
  const base = /^k[A-Z]/.test(coin) ? coin.slice(1) : coin;
  return base.slice(0, base.length <= 3 ? base.length : 2).toUpperCase();
}
