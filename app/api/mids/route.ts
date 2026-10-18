import { NextResponse } from "next/server";
import { getMids } from "@/lib/prices";
import { cached } from "@/lib/cache";

export const dynamic = "force-dynamic";

// GET /api/mids?coins=BTC,ETH (omit coins for every tradable market)
export async function GET(req: Request) {
  const coins = (new URL(req.url).searchParams.get("coins") ?? "").split(",").map((c) => c.trim()).filter(Boolean).slice(0, 120);
  try {
    const key = coins.length ? `mids:${[...coins].sort().join(",")}` : "mids";
    return NextResponse.json(await cached(key, 2_000, () => getMids(coins)), { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "price feed unavailable" }, { status: 502 });
  }
}
