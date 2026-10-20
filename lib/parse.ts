// Turns a tweet like "@xPerpBot Open 50x long on btc tp 90k sl 75k" into an order.
// Deterministic on purpose: the bot echoes what it understood, so no surprises.
// Tested against a corpus of messy real-world phrasings in tests/parse.test.ts.

export interface ParsedCall {
  coin: string;
  side: 1 | -1;
  leverage: number;
  tp: number | null;
  sl: number | null;
}

export interface ParseOptions {
  /** Known market names (BTC, ETH, kPEPE…). When given, a word naming one of them wins. */
  markets?: Iterable<string>;
}

const ALIASES: Record<string, string> = {
  BITCOIN: "BTC", XBT: "BTC",
  ETHER: "ETH", ETHEREUM: "ETH",
  SOLANA: "SOL",
  DOGECOIN: "DOGE",
  RIPPLE: "XRP",
  HYPERLIQUID: "HYPE",
  BINANCE: "BNB",
};

// Words that can never be a market name.
const STOPWORDS = new Set([
  "OPEN", "OPENING", "LONG", "LONGING", "LONGED", "SHORT", "SHORTING", "SHORTED", "BUY", "BUYING", "SELL", "SELLING",
  "ON", "AT", "IN", "OF", "TP", "TP1", "TP2", "TP3", "SL", "STOP", "STOPLOSS", "LOSS", "TAKE", "PROFIT", "TARGET", "TARGETS",
  "WITH", "AND", "THE", "A", "AN", "LEV", "LEVERAGE", "X", "ENTRY", "ENTRIES", "MARKET", "PERP", "PERPS", "FUTURES",
  "PAPER", "POSITION", "TRADE", "TRADING", "CALL", "CALLING", "I", "IM", "AM", "GOING", "NOW", "HERE", "MY", "FOR", "TO",
  "OK", "OKAY", "LETS", "LET", "DO", "IT", "IS", "THIS", "THAT", "GUYS", "GM", "LFG", "PLS", "PLEASE", "SER", "FAM", "BRO",
  "NOT", "FINANCIAL", "ADVICE", "NFA", "DYOR", "RISKY", "DEGEN", "APE", "APING", "BULLISH", "BEARISH", "BULL", "BEAR",
  "PRICE", "LEVELS", "SETUP", "IDEA", "SIGNAL", "SIGNALS", "LIMIT", "SPOT", "SIZE", "MARGIN", "USD", "USDT", "USDC",
  "K", "M", "HTTPS", "HTTP", "WWW", "COM", "CO", "CRYPTO", "COIN", "TOKEN", "CHART", "PUMP", "DUMP", "MOON", "WORK", "THING", "REAL",
]);

/** "90k" -> 90000, "1.2m" -> 1200000, "$90,000" -> 90000, "0.15" -> 0.15 */
export function parseAmount(raw: string): number | null {
  const m = raw.trim().toLowerCase().replace(/[$,]/g, "").match(/^(\d+(?:\.\d+)?)\s*([km]?)$/);
  if (!m) return null;
  const n = parseFloat(m[1]) * (m[2] === "k" ? 1e3 : m[2] === "m" ? 1e6 : 1);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const NUM = String.raw`\$?(\d[\d,]*(?:\.\d+)?\s*[kKmM]?)\b`;
const LEAD = String.raw`\s*[:@=]?\s*(?:at|of|around|near)?\s*[:@=]?\s*`; // "tp: 90k", "tp @ 90k", "take profit at 90k"

/** "BTC/USDT", "ETH-USD", "SOLUSDC", "BTCPERP" -> base symbol. Other words come back unchanged (upper-cased). */
export function baseSymbol(word: string): string {
  const w = word.toUpperCase().replace(/[^A-Z0-9/-]/g, "");
  const m = w.match(/^([A-Z][A-Z0-9]{1,9}?)(?:[/-]?(?:USDT|USDC|USD|PERP|USDTPERP))$/);
  return m ? m[1] : w;
}

export function parseCall(input: string, opts: ParseOptions = {}): ParsedCall | { error: string } {
  const text = input
    .replace(/https?:\/\/\S+/gi, " ")   // links
    .replace(/@\w+/g, " ")              // mentions
    .replace(/\s+/g, " ")
    .trim();

  const sideM = text.match(/\b(long|short|buy|sell)(?:ing|ed|s)?\b/i);
  if (!sideM) return { error: "Say long or short." };
  const side: 1 | -1 = /^(long|buy)/i.test(sideM[1]) ? 1 : -1;

  // "1,000x" is a real leverage now (Jupiter YOLO), so thousands separators count.
  const levM = text.match(/\b(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*x\b/i)
    ?? text.match(/\bx\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\b/i)
    ?? text.match(/\b(?:lev|leverage)\s*[:=]?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\b/i);
  const leverage = levM ? parseFloat(levM[1].replace(/,/g, "")) : 1;

  // "tp1 90k tp2 95k": the first target is the one that settles the call.
  const tpM = text.match(new RegExp(String.raw`\b(?:tp\s?[1-3]?\b|take\s*profits?|targets?)` + LEAD + NUM, "i"));
  const slM = text.match(new RegExp(String.raw`\b(?:sl\b|stop\s*loss|stoploss|stop)` + LEAD + NUM, "i"));
  const tp = tpM ? parseAmount(tpM[1]) : null;
  const sl = slM ? parseAmount(slM[1]) : null;

  const known = new Set([...(opts.markets ?? [])].map((m) => m.toUpperCase()));
  const normalise = (w: string): string | null => {
    const raw = w.replace(/^[#$(]+|[),.!?:;'"]+$/g, "");
    if (!raw || /^\d/.test(raw) || /^\d+(\.\d+)?\s*[xkm]$/i.test(raw)) return null;
    let c = baseSymbol(raw);
    if (c.length < 2 || !/^[A-Z]/.test(c)) return null;
    c = ALIASES[c] ?? c;
    if (known.size && known.has(`K${c}`) && !known.has(c)) c = `K${c}`; // "pepe" -> kPEPE markets
    if (STOPWORDS.has(c)) return null;
    return c;
  };
  const knownName = (c: string | null) => c && (known.has(c) || known.has(c.replace(/^K/, "k"))) ? c.replace(/^K([A-Z])/, "k$1") : null;

  const words = text.split(" ");
  const sideAt = words.findIndex((w) => /^(long|short|buy|sell)(ing|ed|s)?[,.:!]?$/i.test(w));
  const candidates: string[] = [];
  const push = (c: string | null) => { if (c && !candidates.includes(c)) candidates.push(c); };

  // 1. $CASHTAG, 2. "on X", 3. the words right after the side word, 4. the word before it, 5. anything else.
  const cashtag = text.match(/\$([a-z][a-z0-9/-]{1,12})\b/i);
  push(cashtag ? normalise(cashtag[1]) : null);
  const onWord = text.match(/\bon\s+\$?([a-z][a-z0-9/-]{1,12})\b/i);
  push(onWord ? normalise(onWord[1]) : null);
  if (sideAt >= 0) {
    for (const w of words.slice(sideAt + 1, sideAt + 4)) { const c = normalise(w); if (c) { push(c); break; } }
    if (sideAt > 0) push(normalise(words[sideAt - 1]));
  }
  for (const w of words) push(normalise(w));

  let coin: string | null = null;
  if (known.size) for (const c of candidates) { const k = knownName(c); if (k) { coin = k; break; } }
  coin ??= candidates[0] ?? null;
  if (!coin) return { error: "Which market? e.g. BTC, ETH, SOL." };

  return { coin, side, leverage, tp, sl };
}
