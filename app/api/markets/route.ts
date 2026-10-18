import { NextResponse } from "next/server";
import { getMarketStats } from "@/lib/hl";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getMarketStats(), { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "market stats unavailable" }, { status: 502 });
  }
}
