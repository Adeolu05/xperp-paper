// Turns a tweet like "@xPerpBot Open 50x long on btc tp 90k sl 75k" into an order.
// Deterministic on purpose: the bot echoes what it understood, so no surprises.
// Tested against a corpus of messy real-world phrasings in tests/parse.test.ts.

export interface ParsedCall {
  coin: string;
  side: 1 | -1;
  leverage: number;
  tp: number | null;
  sl: number | null;
  /** "tp 3x" (the margin triples) or "tp 200%": a return on margin in %, priced at the entry. tp is null then. */
  tpPct: number | null;
  /** "sl 50%" (half the margin lost) as -50. sl is null then. */
  slPct: number | null;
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

const clean = (input: string) => input
  .replace(/https?:\/\/\S+/gi, " ")   // links
  .replace(/@\w+/g, " ")              // mentions
  .replace(/\s+/g, " ")
  .trim();

// A target is a price ("tp 90k") or a return on margin ("tp 3x", "tp 200%"); a stop is a price or the share of
// the margin lost ("sl 50%"). "tp1 90k tp2 95k": the first target is the one that settles the call.
const TP_RE = new RegExp(String.raw`\b(?:tp\s?[1-3]?\b|take\s*profits?|targets?)` + LEAD + String.raw`(?:\+?(\d+(?:\.\d+)?)(x|\s?%)(?!\w)|` + NUM + ")", "i");
const SL_RE = new RegExp(String.raw`\b(?:sl\b|stop\s*loss|stoploss|stop)` + LEAD + String.raw`(?:-?(\d+(?:\.\d+)?)\s?%|` + NUM + ")", "i");

/** The target and stop in a post, and the text without the "tp 3x" / "sl 50%" parts so they aren't read as leverage. */
export function readTargets(input: string): Pick<ParsedCall, "tp" | "sl" | "tpPct" | "slPct"> & { rest: string } | { error: string } {
  let rest = clean(input);
  const tpM = rest.match(TP_RE);
  const slM = rest.match(SL_RE);
  let tp: number | null = null, tpPct: number | null = null, sl: number | null = null, slPct: number | null = null;
  if (tpM?.[1]) {
    const n = parseFloat(tpM[1]);
    tpPct = tpM[2] === "x" || tpM[2] === "X" ? (n - 1) * 100 : n;
    if (!(tpPct > 0)) return { error: tpM[2].toLowerCase() === "x" ? `"tp 3x" means 3 times your margin, so it has to be more than 1x.` : "A target in % has to be a gain." };
    rest = rest.replace(tpM[0], " ");
  } else if (tpM) tp = parseAmount(tpM[3]);
  if (slM?.[1]) {
    const n = parseFloat(slM[1]);
    if (!(n > 0 && n < 100)) return { error: "A stop in % is the part of your margin you'd lose, so it has to be under 100%." };
    slPct = -n;
    rest = rest.replace(slM[0], " ");
  } else if (slM) sl = parseAmount(slM[2]);
  return { tp, sl, tpPct, slPct, rest };
}

export function parseCall(input: string, opts: ParseOptions = {}): ParsedCall | { error: string } {
  const text = clean(input);

  const sideM = text.match(/\b(long|short|buy|sell)(?:ing|ed|s)?\b/i);
  if (!sideM) return { error: "Say long or short." };
  const side: 1 | -1 = /^(long|buy)/i.test(sideM[1]) ? 1 : -1;

  const t = readTargets(text);
  if ("error" in t) return t;
  const { tp, sl, tpPct, slPct } = t;

  // "1,000x" is a real leverage now (Jupiter YOLO), so thousands separators count. "tp 3x" is a target, not leverage.
  const levText = t.rest;
  const levM = levText.match(/\b(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*x\b/i)
    ?? levText.match(/\bx\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\b/i)
    ?? levText.match(/\b(?:lev|leverage)\s*[:=]?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\b/i);
  const leverage = levM ? parseFloat(levM[1].replace(/,/g, "")) : 1;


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

  return { coin, side, leverage, tp, sl, tpPct, slPct };
}
