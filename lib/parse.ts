// Turns a tweet like "@xPerpBot Open 50x long on btc tp 90k sl 75k" into an order.
// Deterministic on purpose: the bot echoes what it understood, so no surprises.

export interface ParsedCall {
  coin: string;
  side: 1 | -1;
  leverage: number;
  tp: number | null;
  sl: number | null;
}

const ALIASES: Record<string, string> = {
  BITCOIN: "BTC", XBT: "BTC",
  ETHER: "ETH", ETHEREUM: "ETH",
  SOLANA: "SOL",
  DOGECOIN: "DOGE",
  RIPPLE: "XRP",
};

const STOPWORDS = new Set([
  "OPEN", "LONG", "SHORT", "BUY", "SELL", "ON", "AT", "TP", "SL", "STOP", "LOSS", "TAKE", "PROFIT",
  "TARGET", "WITH", "AND", "THE", "A", "AN", "LEV", "LEVERAGE", "X", "ENTRY", "MARKET", "PERP", "PERPS",
  "PAPER", "POSITION", "TRADE", "I", "IM", "AM", "GOING", "NOW", "HERE", "MY", "FOR", "TO",
]);

/** "90k" -> 90000, "1.2m" -> 1200000, "$90,000" -> 90000, "0.15" -> 0.15 */
export function parseAmount(raw: string): number | null {
  const m = raw.trim().toLowerCase().replace(/[$,]/g, "").match(/^(\d+(?:\.\d+)?)\s*([km]?)$/);
  if (!m) return null;
  const n = parseFloat(m[1]) * (m[2] === "k" ? 1e3 : m[2] === "m" ? 1e6 : 1);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const NUM = String.raw`\$?(\d[\d,]*(?:\.\d+)?\s*[kKmM]?)\b`;

export function parseCall(input: string): ParsedCall | { error: string } {
  const text = input.replace(/@\w+/g, " ").replace(/\s+/g, " ").trim();

  const sideM = text.match(/\b(long|short|buy|sell)\b/i);
  if (!sideM) return { error: "Say long or short." };
  const side: 1 | -1 = /long|buy/i.test(sideM[1]) ? 1 : -1;

  const levM = text.match(/\b(\d+(?:\.\d+)?)\s*x\b/i) ?? text.match(/\bx\s*(\d+(?:\.\d+)?)\b/i);
  const leverage = levM ? parseFloat(levM[1]) : 1;

  const tpM = text.match(new RegExp(String.raw`\b(?:tp|take\s*profit|target)\s*[:@=]?\s*` + NUM, "i"));
  const slM = text.match(new RegExp(String.raw`\b(?:sl|stop(?:\s*loss)?)\s*[:@=]?\s*` + NUM, "i"));
  const tp = tpM ? parseAmount(tpM[1]) : null;
  const sl = slM ? parseAmount(slM[1]) : null;

  let coin: string | null = null;
  const cashtag = text.match(/\$([a-z][a-z0-9]{1,9})\b/i);
  const onWord = text.match(/\bon\s+\$?([a-z][a-z0-9]{1,9})\b/i);
  if (cashtag) coin = cashtag[1];
  else if (onWord && !STOPWORDS.has(onWord[1].toUpperCase())) coin = onWord[1];
  else {
    // Fall back to the first word that isn't a keyword or a number.
    for (const w of text.split(" ")) {
      const clean = w.replace(/[^a-z0-9]/gi, "").toUpperCase();
      if (clean.length >= 2 && /^[A-Z]/.test(clean) && !STOPWORDS.has(clean) && !/^\d/.test(clean)) {
        coin = clean;
        break;
      }
    }
  }
  if (!coin) return { error: "Which market? e.g. BTC, ETH, SOL." };
  coin = coin.toUpperCase();
  coin = ALIASES[coin] ?? coin;

  return { coin, side, leverage, tp, sl };
}
