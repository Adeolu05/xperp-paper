// POST /api/positions/:ref/close  -> settle an open call at the current mark, before any level hits.
//   Caller from the site: body { token }, the signed token only the opener's browser has.
//   Bot (reply "@xPerpBot close"): Authorization: Bearer BOT_SECRET, body { by } matching the caller.
import { NextResponse } from "next/server";
import { resolveRef } from "@/lib/resolve";
import { computeOutcome } from "@/lib/outcome";
import { getMids } from "@/lib/prices";
import { pnlPct } from "@/lib/position";
import { updatePosition } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const r = await resolveRef(ref);
  if (!r || !r.stored) return NextResponse.json({ error: "Closing needs a stored call (short link)." }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { token?: string; by?: string };
  const auth = req.headers.get("authorization") ?? "";
  const isBot = !!process.env.BOT_SECRET && auth === `Bearer ${process.env.BOT_SECRET}`;
  const owns = body.token && body.token === r.stored.token;
  const botFor = isBot && body.by && r.position.by && body.by.toLowerCase() === r.position.by.toLowerCase();
  if (!owns && !botFor) return NextResponse.json({ error: "Only the caller can close this." }, { status: 403 });

  if (r.stored.closed) return NextResponse.json({ ok: true, already: true, outcome: r.stored.closed });
  // If a level already hit, that result stands.
  const { outcome, price } = await computeOutcome(r.position, r.stored.scanned);
  if (outcome.status !== "open") {
    r.stored.closed = { status: outcome.status, exitPrice: outcome.exitPrice as number, exitTime: outcome.exitTime as number, pnlPct: pnlPct(r.position, outcome.exitPrice as number) };
  } else {
    const mark = price ?? (await getMids([r.position.c]))[r.position.c];
    if (!mark) return NextResponse.json({ error: "No price right now. Try again in a moment." }, { status: 503 });
    r.stored.closed = { status: "closed", exitPrice: mark, exitTime: Date.now(), pnlPct: pnlPct(r.position, mark), by: isBot ? "bot" : "caller" };
  }
  await updatePosition(r.stored);
  return NextResponse.json({ ok: true, outcome: r.stored.closed });
}
