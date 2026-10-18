// POST /api/positions, open a paper position and get its share link.
// This is the endpoint the X bot calls later: send { text, by, src: "x", ref }.
//
// Body (either a structured order or free text):
//   { coin: "BTC", side: "long", leverage: 50, margin: 100, tp: 90000, sl: 75000, by?: "coon" }
//   { text: "Open 50x long on btc tp 90k sl 75k", by?: "coon", src?: "x", ref?: "<tweet url>" }
import { NextResponse } from "next/server";
import { getMids, SOURCE_NAME } from "@/lib/prices";
import { parseCallSmart } from "@/lib/llmParse";
import { cached } from "@/lib/cache";
import { getMarketStats } from "@/lib/hl";
import { checkDraft, normalizeTheme, liqPrice, type Position, type Side } from "@/lib/position";
import { newNonce, signPosition } from "@/lib/token";
import { baseUrl } from "@/lib/url";
import { savePosition } from "@/lib/store";
import { clientIp, isBotRequest } from "@/lib/auth";
import { allow } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Send a JSON body." }, { status: 400 });
  }

  const isBot = isBotRequest(req);
  if (!isBot) {
    // Web opens: per address, generous for people, tight for scripts.
    const ip = clientIp(req);
    if (!(await allow(`open:${ip}:m`, 20, 60)) || !(await allow(`open:${ip}:d`, 300, 86_400)))
      return NextResponse.json({ error: "Too many calls from this connection. Slow down a little." }, { status: 429 });
  }

  let coin: string, side: Side, leverage: number, tp: number | null, sl: number | null;
  let parsedBy: "rules" | "llm" | "form" = "form";
  if (typeof body.text === "string") {
    const markets = await cached("markets", 10_000, getMarketStats).then((m) => m.map((x) => x.coin)).catch(() => undefined);
    // The LLM fallback is for tweets (the bot); the site has a form, and a public LLM path would just burn quota.
    const parsed = await parseCallSmart(body.text.slice(0, 600), markets, { llm: isBot });
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 422 });
    ({ coin, side, leverage, tp, sl } = parsed);
    parsedBy = parsed.via;
  } else {
    coin = String(body.coin ?? "").toUpperCase();
    side = body.side === "short" || body.side === -1 ? -1 : 1;
    leverage = Number(body.leverage ?? 1);
    tp = num(body.tp);
    sl = num(body.sl);
    if (Number.isNaN(tp) || Number.isNaN(sl)) return NextResponse.json({ error: "TP and SL must be numbers." }, { status: 422 });
  }
  const margin = Number(body.margin ?? 100);

  let mids: Record<string, number>;
  try {
    mids = await getMids([coin]);
  } catch {
    return NextResponse.json({ error: `Couldn't get a ${SOURCE_NAME} price. Try again.` }, { status: 502 });
  }
  const price = mids[coin];
  if (!price) return NextResponse.json({ error: `No ${SOURCE_NAME} price for ${coin}, so it can't be traded here.` }, { status: 422 });

  const { errors, warnings } = checkDraft({ coin, side, leverage, margin, tp, sl }, price);
  if (errors.length) return NextResponse.json({ error: errors[0], errors }, { status: 422 });

  if (body.src === "x" && !isBot) return NextResponse.json({ error: "src=x is reserved for the bot." }, { status: 403 });

  const by = typeof body.by === "string" ? body.by.replace(/[^\w]/g, "").slice(0, 32) || undefined : undefined;
  const position: Position = {
    v: 1,
    c: coin,
    s: side,
    l: Math.round(leverage * 10) / 10,
    m: Math.round(margin * 100) / 100,
    e: price,
    t: tp,
    x: sl,
    ts: Date.now(),
    by,
    src: body.src === "x" ? "x" : "web",
    ref: typeof body.ref === "string" && /^https:\/\/(x|twitter)\.com\/[\w]+\/status\/\d+$/.test(body.ref) ? body.ref : undefined,
    tl: typeof body.tail === "string" && body.tail.length <= 400 ? body.tail : undefined,
    fd: body.fade && typeof body.tail === "string" ? 1 : undefined,
    th: normalizeTheme(body.theme),
    n: newNonce(),
  };

  const token = signPosition(position);
  const base = await baseUrl();
  const stored = await savePosition(token, position).catch(() => null);
  const ref = stored ? stored.id : token;
  return NextResponse.json({
    id: stored?.id ?? null,
    token,
    url: `${base}/p/${ref}`,
    embedUrl: `${base}/embed/${ref}`,
    longUrl: `${base}/p/${token}`,
    position,
    liquidation: liqPrice(position),
    warnings,
    parsedBy,
  });
}
