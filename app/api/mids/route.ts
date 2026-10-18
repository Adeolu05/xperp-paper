import { NextResponse } from "next/server";
import { getMids } from "@/lib/hl";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getMids(), { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "price feed unavailable" }, { status: 502 });
  }
}
