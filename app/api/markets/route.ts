import { NextResponse } from "next/server";
import { getMarketStats } from "@/lib/hl";
import { cached } from "@/lib/cache";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await cached("markets", 10_000, getMarketStats), { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "market stats unavailable" }, { status: 502 });
  }
}
