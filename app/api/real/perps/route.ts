// GET /api/real/perps?wallet=<address>
// The signed-in user's open Jupiter Perps positions and the SOL, USDC and JupUSD balances the trade ticket needs.
import { NextResponse } from "next/server";
import { Connection, PublicKey } from "@solana/web3.js";
import { realUser } from "@/lib/real";
import { solana } from "@/lib/solana";
import { PerpsApiError, perpsErrorText, perpsPositions } from "@/lib/jup/perpsApi";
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
  const [positions, balances] = await Promise.allSettled([
    perpsPositions(wallet),
    Promise.all([conn.getBalance(owner), tokenBalance(conn, owner, USDC_MINT), tokenBalance(conn, owner, JUPUSD_MINT)])
      .then(([lamports, usdc, jupusd]) => ({ sol: lamports / 1e9, usdc, jupusd })),
  ]);
  return NextResponse.json({
    positions: positions.status === "fulfilled" ? positions.value : null,
    balances: balances.status === "fulfilled" ? balances.value : null,
    error: positions.status === "rejected"
      ? (positions.reason instanceof PerpsApiError ? perpsErrorText(positions.reason) : "Couldn't reach Jupiter Perps.")
      : balances.status === "rejected" ? "Couldn't read the wallet's balances from Solana." : null,
  }, { headers: { "cache-control": "no-store" } });
}
