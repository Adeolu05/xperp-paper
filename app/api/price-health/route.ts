// GET /api/price-health -> which price source is active and whether each step works right now.
import { NextResponse } from "next/server";
import { SOURCE } from "@/lib/prices";
import * as pyth from "@/lib/pyth";

export const dynamic = "force-dynamic";

async function step<T>(fn: () => Promise<T>) {
  const t0 = Date.now();
  try { return { ok: true, ms: Date.now() - t0, value: await fn() }; }
  catch (e) { return { ok: false, ms: Date.now() - t0, error: (e as Error).message, cause: String((e as { cause?: unknown }).cause ?? "") }; }
}

export async function GET() {
  const feeds = await step(async () => (await pyth.feedMap()).size);
  const mids = await step(() => pyth.getMids(["BTC", "ETH"]));
  const candles = await step(async () => (await pyth.getCandles("BTC", Date.now() - 10 * 60_000, Date.now(), "1m")).length);
  return NextResponse.json({ source: SOURCE, hermes: process.env.PYTH_HERMES_URL ?? process.env.NEXT_PUBLIC_PYTH_HERMES_URL ?? "default", feeds, mids, candles }, { headers: { "cache-control": "no-store" } });
}
