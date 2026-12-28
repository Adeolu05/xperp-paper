// GET  /api/positions/:ref   -> position + current outcome (ref = short id or token)
// PATCH /api/positions/:id   -> bot attaches tweet ids / marks notified (needs BOT_SECRET)
import { NextResponse } from "next/server";
import { resolveRef } from "@/lib/resolve";
import { computeOutcome, shouldPersistScan } from "@/lib/outcome";
import { liqPrice } from "@/lib/position";
import { getPosition, updatePosition } from "@/lib/store";
import { isBotRequest } from "@/lib/auth";
import { getAutopsy } from "@/lib/autopsies";
import { autopsyLine } from "@/lib/autopsy";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const r = await resolveRef(ref);
  if (!r) return NextResponse.json({ error: "not found" }, { status: 404 });
  let { outcome, price, pnlPct, scanned } = await computeOutcome(r.position, r.stored?.scanned);

  if (r.stored?.closed) {
    // Already settled (level hit, closed by the caller, or expired): that result stands.
    outcome = { status: r.stored.closed.status, exitPrice: r.stored.closed.exitPrice, exitTime: r.stored.closed.exitTime };
    pnlPct = r.stored.closed.pnlPct;
  } else if (r.stored && outcome.status !== "open") {
    // Persist a final outcome once, so the feed and bot don't recompute forever.
    r.stored.closed = { status: outcome.status, exitPrice: outcome.exitPrice as number, exitTime: outcome.exitTime as number, pnlPct: pnlPct as number, by: outcome.status === "closed" ? "expiry" : undefined };
    await updatePosition(r.stored).catch(() => {});
  } else if (r.stored && shouldPersistScan(r.stored.scanned, scanned, r.position.ts)) {
    r.stored.scanned = scanned;
    await updatePosition(r.stored).catch(() => {});
  }

  const end = outcome.status !== "open" ? { status: outcome.status, exitPrice: outcome.exitPrice as number, exitTime: outcome.exitTime as number, pnlPct: pnlPct as number } : null;
  const autopsy = end ? await getAutopsy(r.stored?.id ?? null, r.position, end) : null;

  return NextResponse.json({
    id: r.stored?.id ?? null,
    verified: r.verified,
    position: r.position,
    liquidation: liqPrice(r.position, outcome.exitTime ?? Date.now()),
    price,
    pnlPct,
    outcome,
    autopsy,
    autopsyLine: autopsy && end ? autopsyLine(r.position, autopsy, end) : null,
    tweetId: r.stored?.tweetId ?? null,
    replyId: r.stored?.replyId ?? null,
    notified: r.stored?.closed?.notified ?? false,
  });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ ref: string }> }) {
  if (!isBotRequest(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { ref } = await params;
  const rec = await getPosition(ref);
  if (!rec) return NextResponse.json({ error: "not found (store disabled or unknown id)" }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { tweetId?: string; replyId?: string; notified?: boolean };
  const idOf = (v: unknown) => (typeof v === "string" && /^\d{1,25}$/.test(v) ? v : undefined);
  if (idOf(body.tweetId)) rec.tweetId = idOf(body.tweetId);
  if (idOf(body.replyId)) rec.replyId = idOf(body.replyId);
  if (body.notified && rec.closed) rec.closed.notified = true;
  await updatePosition(rec);
  return NextResponse.json({ ok: true });
}
