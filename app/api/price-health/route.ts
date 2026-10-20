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

// Solana RPC for the real-money layer: which host is configured (key hidden) and whether it answers.
async function solanaRpc() {
  const url = process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "";
  if (!url) return { configured: false };
  let host = "unknown";
  try { host = new URL(url).host; } catch {}
  const health = await step(async () => {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSlot" }), cache: "no-store" });
    if (!r.ok) throw new Error(`rpc ${r.status}`);
    const j = (await r.json()) as { result?: number; error?: { message: string } };
    if (j.error) throw new Error(j.error.message);
    return { slot: j.result };
  });
  return { configured: true, host, browserKey: process.env.NEXT_PUBLIC_SOLANA_RPC_URL ? "set" : "missing", health };
}

export async function GET() {
  const feeds = await step(async () => (await pyth.feedMap()).size);
  const mids = await step(() => pyth.getMids(["BTC", "ETH", "SOL", "LINK"]));
  const candles = await step(async () => (await pyth.getCandles("BTC", Date.now() - 10 * 60_000, Date.now(), "1m")).length);
  const solana = await solanaRpc();
  return NextResponse.json({ wanted: WANTED, using: SOURCE, pythKey: pyth.hasKey() ? "set" : "missing", feeds, mids, candles, solana }, { headers: { "cache-control": "no-store" } });
}
