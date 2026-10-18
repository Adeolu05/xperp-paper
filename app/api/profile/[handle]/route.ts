// GET /api/profile/:handle -> { stats, calls }
import { NextResponse } from "next/server";
import { storeEnabled } from "@/lib/store";
import { computeStats, loadCalls } from "@/lib/profile";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ handle: string }> }) {
  const { handle: raw } = await params;
  const handle = raw.replace(/^@/, "").replace(/[^\w]/g, "").slice(0, 32).toLowerCase();
  if (!handle) return NextResponse.json({ error: "handle required" }, { status: 400 });
  if (!storeEnabled()) return NextResponse.json({ enabled: false, stats: null, calls: [] });
  const calls = await loadCalls(handle);
  return NextResponse.json({ enabled: true, stats: computeStats(handle, calls), calls }, { headers: { "cache-control": "no-store" } });
}
