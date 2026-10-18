// GET /api/price-health -> which price source is active and whether each step works right now.
import { NextResponse } from "next/server";
import { SOURCE, WANTED } from "@/lib/prices";
import * as pyth from "@/lib/pyth";

export const dynamic = "force-dynamic";

async function step<T>(fn: () => Promise<T>) {
  const t0 = Date.now();
  try { const value = await fn(); return { ok: true, ms: Date.now() - t0, value }; }
  catch (e) { return { ok: false, ms: Date.now() - t0, error: (e as Error).message, cause: String((e as { cause?: unknown }).cause ?? "") }; }
}

export async function GET() {
  const feeds = await step(async () => (await pyth.feedMap()).size);
  const mids = await step(() => pyth.getMids(["BTC", "ETH", "SOL", "LINK"]));
  const candles = await step(async () => (await pyth.getCandles("BTC", Date.now() - 10 * 60_000, Date.now(), "1m")).length);
  return NextResponse.json({ wanted: WANTED, using: SOURCE, pythKey: pyth.hasKey() ? "set" : "missing", feeds, mids, candles }, { headers: { "cache-control": "no-store" } });
}
