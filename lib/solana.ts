// Server-side Solana RPC for the real-money routes. Tries SOLANA_RPC_URL first and falls back to Solana's
// public endpoint when it answers 429 (rate limit or monthly cap), a 5xx, or not at all, so balances and
// fill checks keep working while a paid key is out of quota.
import "server-only";
import { Connection } from "@solana/web3.js";

const PUBLIC_RPC = "https://api.mainnet-beta.solana.com";
const URLS = [...new Set([process.env.SOLANA_RPC_URL, process.env.NEXT_PUBLIC_SOLANA_RPC_URL, PUBLIC_RPC].filter((u): u is string => !!u))];

async function failover(_input: unknown, init?: RequestInit): Promise<Response> {
  let last: Response | Error = new Error("No Solana RPC answered.");
  for (const url of URLS) {
    try {
      const r = await fetch(url, init);
      if (r.status !== 429 && r.status < 500) return r;
      last = r;
    } catch (e) { last = e as Error; }
  }
  if (last instanceof Response) return last;
  throw last;
}

export const solana = () => new Connection(URLS[0], { commitment: "confirmed", fetch: failover as never, disableRetryOnRateLimit: true });
