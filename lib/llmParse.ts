// Second-chance parser. The deterministic parser in parse.ts runs first and is free; when it can't
// read a tweet and an LLM endpoint is configured, the text goes to a small model that must answer
// with strict JSON. Whatever comes back is validated against the same rules as a typed order, and
// the bot still echoes what it understood, so a misread never silently opens a position.
//
//   LLM_PARSER_URL    OpenAI-compatible chat completions URL. Default: Groq (free tier is enough).
//   LLM_PARSER_KEY    API key for that endpoint. Unset = the fallback is off.
//   LLM_PARSER_MODEL  Model name. Default: llama-3.1-8b-instant.
import { parseCall, baseSymbol, type ParsedCall } from "./parse.ts";

const URL_ = process.env.LLM_PARSER_URL || "https://api.groq.com/openai/v1/chat/completions";
const KEY = process.env.LLM_PARSER_KEY || "";
const MODEL = process.env.LLM_PARSER_MODEL || "llama-3.1-8b-instant";
const TIMEOUT_MS = 6000;

export const llmEnabled = () => !!KEY;

const SYSTEM = `You read crypto trading calls written casually on X (Twitter) and extract one order as JSON.
Return ONLY a JSON object: {"coin": string|null, "side": "long"|"short"|null, "leverage": number|null, "tp": number|null, "sl": number|null}.
Rules: coin is the base ticker in upper case (BTC, ETH, SOL), never a pair or a word like "guys". "buy" means long, "sell" means short.
leverage is a number like 20 for "20x", "x20", "lev 20"; null if not stated. tp is the take-profit / target price, sl the stop-loss price,
as absolute prices (90k = 90000, 1.2m = 1200000); null if not stated. If there are several targets use the first. Never invent values.
If the text is not a trading call at all, return all nulls.`;

interface Raw { coin?: unknown; side?: unknown; leverage?: unknown; tp?: unknown; sl?: unknown }

/** Turn the model's JSON into a ParsedCall, or null if it doesn't hold up. Exported for tests. */
export function validateLlm(raw: Raw, markets?: Iterable<string>): ParsedCall | null {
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
  if (!side) return null;
  const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : typeof v === "string" && /^\d+(\.\d+)?$/.test(v) ? Number(v) : null);
  const leverage = num(raw.leverage) ?? 1;
  if (leverage > 1000) return null;
  return { coin, side, leverage, tp: num(raw.tp), sl: num(raw.sl) };
}

/** Ask the model. Returns null on any failure; callers fall back to the deterministic error. */
export async function llmParse(text: string, markets?: Iterable<string>, fetchFn: typeof fetch = fetch): Promise<ParsedCall | null> {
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
        model: MODEL,
        temperature: 0,
        max_tokens: 120,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM + (list.length ? `\nMarkets available: ${list.join(", ")}.` : "") },
          { role: "user", content: text.slice(0, 500) },
        ],
      }),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = j.choices?.[0]?.message?.content ?? "";
    const m = content.match(/\{[\s\S]*\}/);
    if (!m) return null;
    return validateLlm(JSON.parse(m[0]) as Raw, markets);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export type SmartParse = (ParsedCall & { via: "rules" | "llm" }) | { error: string };

/** Rules first, model second (only when the caller allows it). */
export async function parseCallSmart(text: string, markets?: Iterable<string>, opts: { llm?: boolean } = {}): Promise<SmartParse> {
  const r = parseCall(text, { markets });
  if (!("error" in r)) return { ...r, via: "rules" };
  if (!llmEnabled() || opts.llm === false) return r;
  const l = await llmParse(text, markets);
  return l ? { ...l, via: "llm" } : r;
}
