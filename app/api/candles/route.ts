import { NextResponse } from "next/server";
import { getCandles } from "@/lib/hl";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const coin = (u.searchParams.get("coin") ?? "").toUpperCase();
  const start = Number(u.searchParams.get("start"));
  const interval = u.searchParams.get("interval") ?? undefined;
  if (!coin || !Number.isFinite(start)) return NextResponse.json({ error: "coin and start required" }, { status: 400 });
  try {
    return NextResponse.json(await getCandles(coin, start, Date.now(), interval), { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "candles unavailable" }, { status: 502 });
  }
}
