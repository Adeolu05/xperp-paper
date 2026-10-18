// GET /api/pyth-feeds?coins=BTC,ETH -> { BTC: "<feed id>", ... }
// Resolves Hyperliquid symbols to Pyth price-feed ids via Hermes, cached for an hour.
import { NextResponse } from "next/server";
import { cached } from "@/lib/cache";

export const dynamic = "force-dynamic";

const HERMES = process.env.PYTH_HERMES_URL ?? "https://hermes.pyth.network";

interface Feed { id: string; attributes: { symbol?: string; base?: string; quote_currency?: string; asset_type?: string; display_symbol?: string } }

async function allCryptoFeeds(): Promise<Map<string, string>> {
  const res = await fetch(`${HERMES}/v2/price_feeds?asset_type=crypto`, { cache: "no-store" });
  if (!res.ok) throw new Error(`hermes ${res.status}`);
  const feeds = (await res.json()) as Feed[];
  const map = new Map<string, string>();
  for (const f of feeds) {
    // Hermes lists symbols as "Crypto.BTC/USD"; some entries also carry base/quote_currency.
    const sym = f.attributes.symbol ?? "";
    const m = sym.match(/^Crypto\.([A-Z0-9]+)\/USD$/i);
    const base = (m ? m[1] : f.attributes.quote_currency === "USD" ? f.attributes.base : undefined)?.toUpperCase();
    if (!base) continue;
    if (!map.has(base)) map.set(base, f.id.startsWith("0x") ? f.id : `0x${f.id}`);
  }
  return map;
}

export async function GET(req: Request) {
  const coins = (new URL(req.url).searchParams.get("coins") ?? "").split(",").map((c) => c.trim()).filter(Boolean).slice(0, 120);
  try {
    const map = await cached("pyth-feeds", 3_600_000, allCryptoFeeds);
    const out: Record<string, string> = {};
    for (const c of coins) {
      const base = /^k[A-Z]/.test(c) ? c.slice(1).toUpperCase() : c.toUpperCase(); // kPEPE -> PEPE (per 1000 units; scaled client-side)
      const id = map.get(base);
      if (id) out[c] = id;
    }
    return NextResponse.json(out, { headers: { "cache-control": "public, max-age=3600" } });
  } catch {
    return NextResponse.json({}, { status: 502 });
  }
}
