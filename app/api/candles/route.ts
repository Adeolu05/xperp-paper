import { NextResponse } from "next/server";
import { getCandles, pickInterval } from "@/lib/prices";
import { cached } from "@/lib/cache";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const coin = (u.searchParams.get("coin") ?? "").toUpperCase();
  const start = Number(u.searchParams.get("start"));
  const interval = u.searchParams.get("interval") ?? undefined;
  if (!coin || !Number.isFinite(start)) return NextResponse.json({ error: "coin and start required" }, { status: 400 });
  try {
    // Bucket the start time so many viewers of the same card share one upstream call.
    const iv = interval ?? pickInterval(Date.now() - start)[0];
    const bucket = Math.floor(start / 60_000);
    const data = await cached(`candles:${coin}:${iv}:${bucket}`, 15_000, () => getCandles(coin, start, Date.now(), iv));
    return NextResponse.json(data, { headers: { "cache-control": "public, max-age=10, s-maxage=10" } });
  } catch {
    return NextResponse.json({ error: "candles unavailable" }, { status: 502 });
  }
}
