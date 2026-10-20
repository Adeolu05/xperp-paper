// AI reader for tweets sent to the bot. The bot runs it (not the web app), so the key lives with the
// bot process. When a model is configured it reads every bot mention, so
// casual posts work ("I bet btc will hit 80k"); the deterministic parser in parse.ts runs alongside
// it and decides alone whenever the model is down, slow or answers nonsense. Whatever the model says
// is validated against the same rules as a typed order, numbers it returns must appear in the post,
// and the bot echoes what it understood, so a misread never silently opens a position.
//
//   LLM_PARSER_URL    OpenAI-compatible chat completions URL. Default: OpenRouter.
//   LLM_PARSER_KEY    API key for that endpoint. Falls back to OPENROUTER_API_KEY on OpenRouter.
//                     Neither set = rules only.
//   LLM_PARSER_MODEL  Model name. Default: deepseek/deepseek-v4.1-flash-1017 with thinking off
//                     (median 0.6s and $0.00003 per tweet on OpenRouter, measured 2026-10-20).
import { parseAmount, parseCall, baseSymbol, readTargets, type ParsedCall } from "./parse.ts";

type Side = 1 | -1;

const URL_ = process.env.LLM_PARSER_URL || "https://openrouter.ai/api/v1/chat/completions";
const KEY = process.env.LLM_PARSER_KEY || (URL_.includes("openrouter.ai") ? process.env.OPENROUTER_API_KEY || "" : "");
export const LLM_MODEL = process.env.LLM_PARSER_MODEL || "deepseek/deepseek-v4.1-flash-1017";
const TIMEOUT_MS = 6000;

export const llmEnabled = () => !!KEY;

const SYSTEM = `You read posts sent to a paper-trading bot on X and pull out the one trade the author is opening.
Reply with JSON only: {"call": boolean, "coin": string|null, "side": "long"|"short"|null, "leverage": number|null, "tp": number|null, "sl": number|null}
call: true when the author opens a position or makes a price call to track ("I bet btc hits 80k"). Questions, jokes, greetings and talk about someone else's trade are false.
coin: the base ticker in upper case (BTC, ETH, SOL), never a pair or a word like "guys".
side: "long" or "short" only when the post says it (long, short, buy, sell) or the mood is unmistakable (bullish, moon, pump = long; bearish, dump, crash = short). A price on its own ("will hit 80k", "going to 3k") is not a side: return null and the bot works it out from the live price.
leverage: 20 for "20x", "x20", "lev 20"; null if not stated.
tp: the take-profit or target price; a predicted price ("will hit 80k") is the target. sl: the stop-loss price. Absolute prices: 90k = 90000, 1.2m = 1200000. If there are several targets use the first.
A target or stop written as a multiple or a percent ("tp 3x", "tp 200%", "sl 50%") is not a price: return null for it.
Never invent a number that is not in the post.`;

interface Raw { call?: unknown; coin?: unknown; side?: unknown; leverage?: unknown; tp?: unknown; sl?: unknown }

/** What the model read. `side` is null when the post names no direction. */
export type LlmCall = Omit<ParsedCall, "side"> & { side: Side | null };

/** Every number written in the post ("90k", "$76,000", "100x" -> 90000, 76000, 100). */
export function amountsIn(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of text.replace(/https?:\/\/\S+/gi, " ").matchAll(/\d[\d,]*(?:\.\d+)?(?:\s*[km](?![a-z]))?/gi)) {
    const n = parseAmount(m[0]);
    if (n != null) out.add(n);
  }
  return out;
}

/** Turn the model's JSON into a call, "none" when it says the post isn't a trade, or null if it doesn't hold up. Exported for tests. */
export function validateLlm(raw: Raw, markets?: Iterable<string>, text?: string): LlmCall | "none" | null {
  if (raw.call === false) return "none";
  const known = new Map([...(markets ?? [])].map((m) => [m.toUpperCase(), m]));
  if (typeof raw.coin !== "string" || !raw.coin.trim()) return null;
  let coin = baseSymbol(raw.coin.trim());
  if (!/^[A-Z][A-Z0-9]{1,9}$/.test(coin)) return null;
  if (known.size) {
    const hit = known.get(coin) ?? known.get(`K${coin}`);
    if (!hit) return null; // only markets we can price
    coin = hit;
  }
  const side = raw.side === "long" || raw.side === "buy" ? 1 : raw.side === "short" || raw.side === "sell" ? -1 : null;
  const written = text ? amountsIn(text) : null;
  const num = (v: unknown): number | null => {
    const n = typeof v === "number" ? v : typeof v === "string" ? parseAmount(v) : null;
    if (n == null || !Number.isFinite(n) || n <= 0) return null;
    return written && !written.has(n) ? null : n; // made up by the model: drop it
  };
  const leverage = num(raw.leverage) ?? 1;
  if (leverage > 1000) return null;
  return { coin, side, leverage, tp: num(raw.tp), sl: num(raw.sl), tpPct: null, slPct: null };
}

/** Ask the model. Returns null on any failure; callers fall back to the rules. */
export async function llmParse(text: string, markets?: Iterable<string>, fetchFn: typeof fetch = fetch): Promise<LlmCall | "none" | null> {
  if (!KEY) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const list = [...(markets ?? [])];
    const res = await fetchFn(URL_, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${KEY}` },
      signal: ctrl.signal,
      body: JSON.stringify({
        model: LLM_MODEL,
        temperature: 0,
        max_tokens: 150,
        response_format: { type: "json_object" },
        // DeepSeek's flash models think by default: 3x slower and sometimes out of tokens before the JSON.
        ...(URL_.includes("openrouter.ai") ? { reasoning: { enabled: false } } : {}),
        messages: [
          { role: "system", content: SYSTEM + (list.length ? `\nMarkets available: ${list.join(", ")}.` : "") },
          { role: "user", content: text.slice(0, 500) },
        ],
      }),
    });
    // Say why in the logs (out of credits, bad key): otherwise the rules quietly take over and it looks like the AI misread.
    if (!res.ok) { console.warn(`AI reader: ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`); return null; }
    const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = j.choices?.[0]?.message?.content ?? "";
    const m = content.match(/\{[\s\S]*\}/);
    if (!m) return null;
    return validateLlm(JSON.parse(m[0]) as Raw, markets, text);
  } catch (e) {
    console.warn(`AI reader: ${(e as Error)?.name === "AbortError" ? `no answer in ${TIMEOUT_MS / 1000}s` : (e as Error)?.message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Directions the post spells out (long/short/buy/sell and their -ing/-ed forms). */
export function statedSides(text: string): Set<Side> {
  const out = new Set<Side>();
  for (const m of text.replace(/@\w+/g, " ").matchAll(/\b(long|short|buy|sell)(?:ing|ed|s)?\b/gi)) out.add(/^(long|buy)/i.test(m[1]) ? 1 : -1);
  return out;
}

/**
 * `side` null means the post gave no direction: the caller works it out from the levels against the
 * live price (sideFromLevels), then falls back to `lean`, the mood the model read ("btc to the moon").
 */
export type SmartParse = (LlmCall & { lean: Side | null; via: "rules" | "llm" }) | { error: string; notCall?: true };

/** The model reads bot mentions when one is configured; the rules decide when it can't. */
export async function parseCallSmart(text: string, markets?: Iterable<string>, fetchFn?: typeof fetch): Promise<SmartParse> {
  const r = parseCall(text, { markets });
  const rules: SmartParse = "error" in r ? r : { ...r, lean: null, via: "rules" };
  if (!llmEnabled()) return rules;
  // "tp 3x", "sl 50%" are read by the rules only: the model would take the 3 for a price.
  const t = readTargets(text);
  if ("error" in t) return t;
  const ai = await llmParse(text, markets, fetchFn);
  if (ai === null) return rules;
  if (ai === "none") return { error: "That doesn't read as a trade. Say the coin and long or short, or a target.", notCall: true };
  // Models guess "long" for any price ("will hit 80k" with BTC above 80k), so the model only picks
  // the side when the post spells one out; then it wins, because it understands "short squeeze, long btc".
  const stated = statedSides(text);
  const side = stated.size ? (ai.side ?? (stated.size === 1 ? [...stated][0] : null)) : null;
  const call = {
    ...ai, side, lean: ai.side,
    ...(t.tpPct != null ? { tp: null, tpPct: t.tpPct } : {}),
    ...(t.slPct != null ? { sl: null, slPct: t.slPct } : {}),
  };
  const same = !("error" in r) && r.coin === call.coin && r.side === call.side && r.leverage === call.leverage && r.tp === call.tp && r.sl === call.sl
    && r.tpPct === call.tpPct && r.slPct === call.slPct;
  return { ...call, via: same ? "rules" : "llm" };
}
