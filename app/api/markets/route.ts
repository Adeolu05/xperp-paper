import { NextResponse } from "next/server";
import { getMarketStats } from "@/lib/hl";
import { priceable } from "@/lib/prices";
import { cached } from "@/lib/cache";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // Only markets the price source can price are offered.
    const stats = await cached("markets", 10_000, getMarketStats);
    const ok = await cached("markets:priceable", 600_000, () => priceable(stats.map((s) => s.coin))).catch(() => null);
    return NextResponse.json(ok ? stats.filter((s) => ok.has(s.coin)) : stats, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "market stats unavailable" }, { status: 502 });
  }
}
