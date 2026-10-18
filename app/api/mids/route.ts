import { NextResponse } from "next/server";
import { getMids } from "@/lib/hl";
import { cached } from "@/lib/cache";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await cached("mids", 2_000, getMids), { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "price feed unavailable" }, { status: 502 });
  }
}
