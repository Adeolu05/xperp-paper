// Fee ledger.
//   GET  /api/ledger?by=handle          -> a caller's earnings summary (public)
//   POST /api/ledger  {fill}            -> record a real-money tail (Bearer BOT_SECRET; called by the
//                                          tail executor once the transaction is confirmed)
//   POST /api/ledger  {payout}          -> record a payout to a caller
import { NextResponse } from "next/server";
import { earnings, recordFill, recordPayout, CALLER_SHARE, MIN_TAIL_USD } from "@/lib/ledger";
import { storeEnabled } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const by = new URL(req.url).searchParams.get("by");
  if (!by) return NextResponse.json({ callerShare: CALLER_SHARE, minTailUsd: MIN_TAIL_USD, enabled: storeEnabled() });
  return NextResponse.json(await earnings(by), { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  if (!process.env.BOT_SECRET || auth !== `Bearer ${process.env.BOT_SECRET}`) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Send a JSON body." }, { status: 400 }); }

  if (body.payout && typeof body.payout === "object") {
    const p = body.payout as { caller?: string; usd?: number; sig?: string };
    if (!p.caller || !(Number(p.usd) > 0) || !p.sig) return NextResponse.json({ error: "payout needs caller, usd, sig" }, { status: 422 });
    const ok = await recordPayout(p.caller, Number(p.usd), p.sig);
    return NextResponse.json({ ok, duplicate: !ok });
  }

  const f = body.fill as Partial<{ id: string; callId: string; caller: string; wallet: string; venue: string; sizeUsd: number; venueFeeUsd: number; feeUsd: number; sig: string }> | undefined;
  if (!f) return NextResponse.json({ error: "Send {fill} or {payout}." }, { status: 422 });
  for (const k of ["id", "callId", "caller", "wallet", "sig"] as const) if (typeof f[k] !== "string" || !f[k]) return NextResponse.json({ error: `fill.${k} required` }, { status: 422 });
  for (const k of ["sizeUsd", "venueFeeUsd", "feeUsd"] as const) if (!(Number(f[k]) >= 0)) return NextResponse.json({ error: `fill.${k} must be a number` }, { status: 422 });
  const rec = await recordFill({ id: f.id!, callId: f.callId!, caller: f.caller!, wallet: f.wallet!, venue: f.venue || "jupiter", sizeUsd: Number(f.sizeUsd), venueFeeUsd: Number(f.venueFeeUsd), feeUsd: Number(f.feeUsd), sig: f.sig! });
  if (!rec) return NextResponse.json({ ok: false, duplicate: true });
  return NextResponse.json({ ok: true, fill: rec });
}
