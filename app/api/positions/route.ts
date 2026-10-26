// POST /api/positions, open a paper position and get its share link.
// This is the endpoint the X bot calls later: send { text, by, src: "x", ref }.
//
// Body (either a structured order or free text):
//   { coin: "BTC", side: "long", leverage: 50, margin: 100, tp: 90000, sl: 75000, by?: "coon" }
//   tpPct / slPct in place of tp / sl: a return on margin in % ("tp 3x" = 200, "sl 50%" = -50), priced at the entry.
//   { text: "Open 50x long on btc tp 90k sl 75k", by?: "coon", src?: "x", ref?: "<tweet url>" }
//   acct: when the caller's X account was made (ms), sent by the bot; the contest keeps fresh accounts out.
//   real: "<signature>" marks the call as made with real money: the signed-in user's wallet must have paid for
//   that transaction, it must have landed in the last 10 minutes, and it must call Jupiter Perps or Jupiter YOLO.
import { NextResponse } from "next/server";
import type { PublicKey } from "@solana/web3.js";
import { getMarketStats, getMids, SOURCE_NAME } from "@/lib/prices";
import { parseCall } from "@/lib/parse";
import { cached } from "@/lib/cache";
import { checkDraft, normalizeTheme, liqPrice, priceForReturn, fmtPct, sideName, type Position, type Side } from "@/lib/position";
import { newNonce, signPosition } from "@/lib/token";
import { baseUrl } from "@/lib/url";
import { saveAccountCreated, savePosition } from "@/lib/store";
import { inContest } from "@/lib/contest";
import { contestNote } from "@/lib/contestBoard";
import { clientIp, isBotRequest } from "@/lib/auth";
import { allow } from "@/lib/ratelimit";
import { realUser } from "@/lib/real";
import { borrowRate } from "@/lib/borrow";
import { solana } from "@/lib/solana";
import { PERPS_PROGRAM_ID } from "@/lib/jup/perpsApi";
import { YOLO_PROGRAM_ID } from "@/lib/jup/yolo";

export const dynamic = "force-dynamic";

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

/** Why `sig` can't back a real call for this request, or null when it can. */
async function checkRealOpen(req: Request, sig: string): Promise<string | null> {
  if (!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(sig)) return "That isn't a transaction signature.";
  const me = await realUser(req);
  if (!me) return "Sign in to post a real call.";
  const conn = solana();
  let tx = null;
  for (let i = 0; i < 5 && !tx; i++) {
    tx = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }).catch(() => null);
    if (!tx) await new Promise((r) => setTimeout(r, 1500));
  }
  if (!tx) return "That transaction hasn't landed yet.";
  if (tx.meta?.err) return "That transaction failed on-chain.";
  if (!tx.blockTime || Date.now() / 1000 - tx.blockTime > 600) return "That transaction is more than 10 minutes old.";
  const keys = tx.transaction.message.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses }).staticAccountKeys.map((k: PublicKey) => k.toBase58());
  if (!me.wallets.includes(keys[0])) return "That transaction wasn't paid by your wallet.";
  const programs = new Set(tx.transaction.message.compiledInstructions.map((ix) => keys[ix.programIdIndex]));
  if (!programs.has(PERPS_PROGRAM_ID) && !programs.has(YOLO_PROGRAM_ID)) return "That isn't a Jupiter trade.";
  return null;
}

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

  let coin: string, side: Side, leverage: number, tp: number | null, sl: number | null, tpPct: number | null, slPct: number | null;
  let parsedBy: "rules" | "form" = "form";
  if (typeof body.text === "string") {
    const markets = await cached("markets", 10_000, getMarketStats).then((m) => m.map((x) => x.coin)).catch(() => undefined);
    // Rules only. The AI reader runs in the bot, which holds its key, and sends what it read as a structured order.
    const parsed = parseCall(body.text.slice(0, 600), { markets });
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 422 });
    ({ coin, side, leverage, tp, sl, tpPct, slPct } = parsed);
    parsedBy = "rules";
  } else {
    coin = String(body.coin ?? "").toUpperCase();
    side = body.side === "short" || body.side === -1 ? -1 : 1;
    leverage = Number(body.leverage ?? 1);
    tp = num(body.tp);
    sl = num(body.sl);
    tpPct = num(body.tpPct);
    slPct = num(body.slPct);
    if ([tp, sl, tpPct, slPct].some(Number.isNaN)) return NextResponse.json({ error: "TP and SL must be numbers." }, { status: 422 });
  }
  const margin = Number(body.margin ?? 100);

  const br = borrowRate(coin, side); // cached, and falls back to the last quoted rates, so it never fails the open
  let mids: Record<string, number>;
  try {
    mids = await getMids([coin]);
  } catch {
    return NextResponse.json({ error: `Couldn't get a ${SOURCE_NAME} price. Try again.` }, { status: 502 });
  }
  const price = mids[coin];
  if (!price) return NextResponse.json({ error: `No ${SOURCE_NAME} price for ${coin}, so it can't be traded here.` }, { status: 422 });

  // "tp 3x", "sl 50%": priced from the entry this position gets, so the return is exact.
  const at = { s: side, e: price, l: Math.round(leverage * 10) / 10 };
  if (tpPct != null) {
    tp = priceForReturn(at, tpPct);
    if (tp == null) return NextResponse.json({ error: `A ${at.l}x ${sideName(side)} can't make ${fmtPct(tpPct)}.` }, { status: 422 });
  }
  if (slPct != null) sl = priceForReturn(at, slPct);

  const { errors, warnings } = checkDraft({ coin, side, leverage, margin, tp, sl }, price);
  if (errors.length) return NextResponse.json({ error: errors[0], errors }, { status: 422 });

  if (body.src === "x" && !isBot) return NextResponse.json({ error: "src=x is reserved for the bot." }, { status: 403 });

  let rx: string | undefined;
  if (typeof body.real === "string") {
    const why = await checkRealOpen(req, body.real);
    if (why) return NextResponse.json({ error: why }, { status: 422 });
    rx = body.real;
  }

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
    th: normalizeTheme(body.theme),
    rx,
    br: await br,
    n: newNonce(),
  };

  const token = signPosition(position);
  const base = await baseUrl();
  const stored = await savePosition(token, position).catch(() => null);
  const ref = stored ? stored.id : token;
  // A bot call during the contest: remember the account's age, and tell the bot where the caller stands.
  let contest: string | undefined;
  if (isBot && position.src === "x" && by) {
    const acct = Number(body.acct);
    if (acct > 0) await saveAccountCreated(by, acct).catch(() => {});
    if (stored && inContest(position.ts)) contest = await contestNote(by, stored.id).catch(() => undefined);
  }
  return NextResponse.json({
    id: stored?.id ?? null,
    token,
    url: `${base}/p/${ref}`,
    embedUrl: `${base}/embed/${ref}`,
    longUrl: `${base}/p/${token}`,
    position,
    liquidation: liqPrice(position, position.ts),
    warnings,
    parsedBy,
    tpPct,
    slPct,
    contest,
  });
}
