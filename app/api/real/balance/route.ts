// GET /api/real/balance?wallet=<address>
// SOL, USDC and JupUSD in one of the signed-in user's wallets, for the wallet menu. Read-only.
import { NextResponse } from "next/server";
import { Connection, PublicKey } from "@solana/web3.js";
import { realUser } from "@/lib/real";
import { solana } from "@/lib/solana";
import { JUPUSD_MINT, USDC_MINT } from "@/lib/jup/markets";

export const dynamic = "force-dynamic";

async function tokenBalance(conn: Connection, owner: PublicKey, mint: string): Promise<number> {
  const r = await conn.getParsedTokenAccountsByOwner(owner, { mint: new PublicKey(mint) });
  return r.value.reduce((sum, a) => sum + (Number(a.account.data.parsed?.info?.tokenAmount?.uiAmount) || 0), 0);
}

export async function GET(req: Request) {
  const me = await realUser(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const wallet = new URL(req.url).searchParams.get("wallet") ?? "";
  if (!me.wallets.includes(wallet)) return NextResponse.json({ error: "That wallet isn't linked to your account." }, { status: 403 });

  const owner = new PublicKey(wallet);
  const conn = solana();
  try {
    const [lamports, usdc, jupusd] = await Promise.all([conn.getBalance(owner), tokenBalance(conn, owner, USDC_MINT), tokenBalance(conn, owner, JUPUSD_MINT)]);
    return NextResponse.json({ sol: lamports / 1e9, usdc, jupusd }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Couldn't reach the Solana RPC." }, { status: 502 });
  }
}
