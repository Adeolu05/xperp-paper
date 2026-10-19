// POST /api/real/tail  { callId, sig }
// After the user has signed and sent a Jupiter open-position transaction from the card, the browser
// reports it here. We verify the Privy session, fetch the transaction, check it really is a perps
// position request signed by one of this user's wallets, read the size out of the instruction data,
// and record a fill in the ledger (fee 0 for the alpha). Nothing here can move money.
import { NextResponse } from "next/server";
import { Connection, PublicKey } from "@solana/web3.js";
import { realUser } from "@/lib/real";
import { resolveRef } from "@/lib/resolve";
import { recordFill } from "@/lib/ledger";
import { decodeIncrease, PERPS_PROGRAM_ID } from "@/lib/jup/perps";

export const dynamic = "force-dynamic";
const RPC = process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";

export async function POST(req: Request) {
  const me = await realUser(req);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { callId?: string; sig?: string };
  if (!body.callId || !body.sig || !/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(body.sig)) return NextResponse.json({ error: "callId and sig required" }, { status: 422 });

  const call = await resolveRef(body.callId);
  if (!call?.stored) return NextResponse.json({ error: "Unknown call." }, { status: 404 });

  // Confirmed on-chain? Give a fresh transaction a few seconds to land.
  const conn = new Connection(RPC, "confirmed");
  let tx = null;
  for (let i = 0; i < 6 && !tx; i++) {
    tx = await conn.getTransaction(body.sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }).catch(() => null);
    if (!tx) await new Promise((r) => setTimeout(r, 1500));
  }
  if (!tx) return NextResponse.json({ error: "Transaction not found yet. Try again in a moment." }, { status: 409 });
  if (tx.meta?.err) return NextResponse.json({ error: "That transaction failed on-chain." }, { status: 422 });

  const keys = tx.transaction.message.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses }).staticAccountKeys.map((k: PublicKey) => k.toBase58());
  const signer = keys[0];
  if (!me.wallets.includes(signer)) return NextResponse.json({ error: "That transaction wasn't signed by your wallet." }, { status: 403 });

  // Find the perps instruction and read the size back out of it.
  let sizeUsd = 0, found = false;
  for (const ix of tx.transaction.message.compiledInstructions) {
    if (keys[ix.programIdIndex] !== PERPS_PROGRAM_ID.toBase58()) continue;
    const d = decodeIncrease(Buffer.from(ix.data));
    if (!d) continue;
    sizeUsd = Number(d.sizeUsdDelta) / 1e6;
    found = true;
  }
  if (!found) return NextResponse.json({ error: "No Jupiter position request in that transaction." }, { status: 422 });

  const caller = call.position.by ?? "anon";
  const fill = await recordFill({ id: body.sig.slice(0, 16), callId: call.stored.id, caller, wallet: signer, venue: "jupiter", sizeUsd, venueFeeUsd: 0, feeUsd: 0, sig: body.sig });
  return NextResponse.json({ ok: true, duplicate: !fill, sizeUsd, caller, wallet: signer, tailer: me.handle });
}
