// GET /api/real/yolo?wallet=<address>
// The signed-in user's Jupiter YOLO state for the Tail-for-real panel: whether YOLO is paused, the wallet's
// open positions, profit the House still owes it, and the SOL, USDC and JupUSD balances the panel needs.
import { NextResponse } from "next/server";
import { Connection, PublicKey } from "@solana/web3.js";
import { realUser } from "@/lib/real";
import { house, ownerState, YoloApiError, yoloErrorText } from "@/lib/jup/yolo";
import { JUPUSD_MINT, USDC_MINT } from "@/lib/jup/markets";

export const dynamic = "force-dynamic";
const RPC = process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";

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
  const conn = new Connection(RPC, "confirmed");
  try {
    const [h, o, lamports, usdc, jupusd] = await Promise.all([
      house(), ownerState(wallet), conn.getBalance(owner), tokenBalance(conn, owner, USDC_MINT), tokenBalance(conn, owner, JUPUSD_MINT),
    ]);
    return NextResponse.json({ house: h, positions: o.positions, queuedUsd: o.queuedUsd, balances: { sol: lamports / 1e9, usdc, jupusd } });
  } catch (e) {
    const error = e instanceof YoloApiError ? yoloErrorText(e.code) : "Couldn't reach Jupiter YOLO or the Solana RPC.";
    return NextResponse.json({ error }, { status: 502 });
  }
}
