// GET  /api/positions/:ref   -> position + current outcome (ref = short id or token)
// PATCH /api/positions/:id   -> bot attaches tweet ids / marks notified (needs BOT_SECRET)
import { NextResponse } from "next/server";
import { resolveRef } from "@/lib/resolve";
import { computeOutcome } from "@/lib/outcome";
import { liqPrice } from "@/lib/position";
import { getPosition, updatePosition } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const r = await resolveRef(ref);
  if (!r) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { outcome, price, pnlPct } = await computeOutcome(r.position);

  // Persist a final outcome once, so the feed and bot don't recompute forever.
  if (r.stored && outcome.status !== "open" && !r.stored.closed) {
    r.stored.closed = { status: outcome.status, exitPrice: outcome.exitPrice as number, exitTime: outcome.exitTime as number, pnlPct: pnlPct as number };
    await updatePosition(r.stored).catch(() => {});
  }

  return NextResponse.json({
    id: r.stored?.id ?? null,
    verified: r.verified,
    position: r.position,
    liquidation: liqPrice(r.position),
    price,
    pnlPct,
    outcome,
    tweetId: r.stored?.tweetId ?? null,
    replyId: r.stored?.replyId ?? null,
    notified: r.stored?.closed?.notified ?? false,
  });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ ref: string }> }) {
  const auth = req.headers.get("authorization") ?? "";
  if (!process.env.BOT_SECRET || auth !== `Bearer ${process.env.BOT_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { ref } = await params;
  const rec = await getPosition(ref);
  if (!rec) return NextResponse.json({ error: "not found (store disabled or unknown id)" }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { tweetId?: string; replyId?: string; notified?: boolean };
  if (body.tweetId) rec.tweetId = String(body.tweetId);
  if (body.replyId) rec.replyId = String(body.replyId);
  if (body.notified && rec.closed) rec.closed.notified = true;
  await updatePosition(rec);
  return NextResponse.json({ ok: true });
}
