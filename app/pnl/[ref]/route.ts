// GET /pnl/:ref -> the PnL card PNG for a settled call (ref = short id or token). The bot attaches it to
// its target hit / stopped / liquidated / closed reply. The call's id picks the art, so every fetch of
// the same call draws the same card. 409 while still open.
import { NextResponse } from "next/server";
import { resolveRef } from "@/lib/resolve";
import { computeOutcome } from "@/lib/outcome";
import { artFor, closedCall, moodOf, pnlCardResponse } from "@/lib/pnl-card";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const r = await resolveRef(ref);
  if (!r) return NextResponse.json({ error: "not found" }, { status: 404 });

  // A stored result stands. Otherwise check now; this route only reads, /api/positions/:ref persists.
  let settled: Parameters<typeof closedCall>[1] | null = r.stored?.closed ?? null;
  if (!settled) {
    const { outcome, pnlPct } = await computeOutcome(r.position, r.stored?.scanned);
    if (outcome.status !== "open" && outcome.exitPrice != null && outcome.exitTime != null)
      settled = { status: outcome.status, exitPrice: outcome.exitPrice, exitTime: outcome.exitTime, pnlPct };
  }
  if (!settled) return NextResponse.json({ error: "still open" }, { status: 409 });

  const call = closedCall(r.position, settled);
  const art = artFor(r.stored?.id ?? r.token, moodOf(call));
  return pnlCardResponse(call, art, { "Cache-Control": "public, max-age=86400" });
}
