// GET /api/price-health -> is the MagicBlock oracle connected, how fresh are the feeds, are candles being recorded.
import { NextResponse } from "next/server";
import { getCandles, getMids } from "@/lib/prices";
import { oracle, fetchLatest, RPC } from "@/lib/oracle";
import { TRADABLE } from "@/lib/magicblock";
import { storeEnabled } from "@/lib/store";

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
  const o = oracle();
  const now = Date.now();
  const ages = TRADABLE.map((f) => ({ coin: f.coin, age: o.prices.has(f.coin) ? now - o.prices.get(f.coin)!.pub : null }));
  const stale = ages.filter((a) => a.age == null || a.age > 60_000).map((a) => a.coin);
  const oracleState = { rpc: new URL(RPC).host, live: o.live(), via: o.via(), socket: o.connected ? "connected" : "down", lastMessageMs: o.lastMsg ? now - o.lastMsg : null, lastPriceMs: Math.max(o.lastTick, o.lastPoll) ? now - Math.max(o.lastTick, o.lastPoll) : null, feeds: TRADABLE.length, fresh: TRADABLE.length - stale.length, stale };
  const http = await step(async () => (await fetchLatest(TRADABLE.slice(0, 4))).size);
  const mids = await step(() => getMids(["BTC", "ETH", "SOL", "PEPE"]));
  const candles = await step(async () => (await getCandles("BTC", now - 10 * 60_000, now, "1m")).length);
  const solana = await solanaRpc();
  return NextResponse.json({ source: "Pyth via MagicBlock", oracle: oracleState, store: storeEnabled() ? "redis" : "memory only", http, mids, candles, solana }, { headers: { "cache-control": "no-store" } });
}
