// POST /api/real/perps/trade
//   { step: "build", wallet, action: "open", coin, side, leverage, pay, amount, tp?, sl?, callId? }
//       -> { tx, ticket, sizeUsd, feeUsd, entry, liq, solNeeded }
//   { step: "build", wallet, action: "close", position }  -> { tx, ticket, sizeUsd, feeUsd, receiveUsd, solNeeded }
//   { step: "execute", wallet, tx, ticket }                -> { txid, status: "confirmed" | "pending" | "failed", recorded }
// Jupiter's Perps API builds the transaction, the user signs it in the browser, and execute hands it back to
// Jupiter. This route never sees a key. The ticket is our signed note of what was built (wallet, action, size and
// the call being tailed, if any), so execute can't be fed a different size. A landed open that tails a call goes
// into the fee ledger against that call (fee 0 for the alpha).
import { NextResponse } from "next/server";
import { VersionedTransaction } from "@solana/web3.js";
import { realUser } from "@/lib/real";
import { solana } from "@/lib/solana";
import { resolveRef } from "@/lib/resolve";
import { recordFill } from "@/lib/ledger";
import { readData, signData } from "@/lib/token";
import { buildPerpsClose, buildPerpsOpen, executePerps, PERPS_MAX_LEVERAGE, PERPS_PROGRAM_ID, PerpsApiError, perpsErrorText, type PerpsCoin } from "@/lib/jup/perpsApi";
import { JUP_COINS } from "@/lib/jup/markets";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface Body {
  step?: string; wallet?: string; action?: string; coin?: string; side?: number; leverage?: number; pay?: string; amount?: string;
  tp?: number | null; sl?: number | null; callId?: string; position?: string; tx?: string; ticket?: string;
}
interface Ticket { w: string; a: "open" | "close"; s: number; c: string | null; x: number }

const bad = (error: string, status = 422) => NextResponse.json({ error }, { status });
const isAddress = (s: unknown): s is string => typeof s === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
const TICKET_MS = 120_000; // a built transaction's blockhash is good for about a minute

/** Wait up to 30 seconds for the transaction to confirm. */
async function landed(sig: string): Promise<"confirmed" | "pending" | "failed"> {
  const conn = solana();
  const start = Date.now();
  while (Date.now() - start < 30_000) {
    const s = (await conn.getSignatureStatuses([sig]).catch(() => null))?.value[0];
    if (s?.err) return "failed";
    if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized") return "confirmed";
    await new Promise((r) => setTimeout(r, 1000));
  }
  return "pending";
}

export async function POST(req: Request) {
  const me = await realUser(req);
  if (!me) return bad("Sign in first.", 401);
  const b = (await req.json().catch(() => ({}))) as Body;
  const wallet = b.wallet ?? "";
  if (!me.wallets.includes(wallet)) return bad("That wallet isn't linked to your account.", 403);

  try {
    if (b.step === "build") {
      if (b.action === "close") {
        if (!isAddress(b.position)) return bad("Which position?");
        const built = await buildPerpsClose(b.position);
        const ticket = signData({ w: wallet, a: "close", s: built.sizeUsd, c: null, x: Date.now() + TICKET_MS } satisfies Ticket);
        return NextResponse.json({ ...built, ticket });
      }
      if (b.action !== "open") return bad("Unknown action.");
      const coin = (b.coin ?? "").toUpperCase();
      if (!(JUP_COINS as readonly string[]).includes(coin)) return bad("Real money trades SOL, ETH and BTC.");
      const side = b.side === 1 || b.side === -1 ? b.side : null;
      if (!side) return bad("Long or short?");
      const lev = Number(b.leverage);
      if (!(lev > 1.1 && lev <= PERPS_MAX_LEVERAGE)) return bad(`Jupiter Perps leverage is above 1.1x and up to ${PERPS_MAX_LEVERAGE}x.`);
      if (b.pay !== "USDC" && b.pay !== "SOL") return bad("Pay with USDC or SOL.");
      if (typeof b.amount !== "string" || !/^[1-9]\d{0,15}$/.test(b.amount)) return bad("How much?");
      const tp = Number(b.tp) > 0 ? Number(b.tp) : null;
      const sl = Number(b.sl) > 0 ? Number(b.sl) : null;
      let callId: string | null = null;
      if (b.callId) {
        const call = await resolveRef(b.callId).catch(() => null);
        callId = call?.stored?.id ?? null;
      }
      const built = await buildPerpsOpen({ wallet, coin: coin as PerpsCoin, side, leverage: lev, pay: b.pay, amount: BigInt(b.amount), tp, sl });
      const ticket = signData({ w: wallet, a: "open", s: built.sizeUsd, c: callId, x: Date.now() + TICKET_MS } satisfies Ticket);
      return NextResponse.json({ ...built, ticket });
    }

    if (b.step === "execute") {
      if (typeof b.tx !== "string" || typeof b.ticket !== "string") return bad("tx and ticket required");
      const t = readData<Ticket>(b.ticket);
      if (!t || t.w !== wallet) return bad("That trade wasn't built for this wallet. Start again.", 403);
      if (t.x < Date.now()) return bad("That quote expired. Open again for a fresh one.", 409);
      let tx: VersionedTransaction;
      try {
        tx = VersionedTransaction.deserialize(Buffer.from(b.tx, "base64"));
      } catch {
        return bad("That isn't a transaction.");
      }
      const keys = tx.message.staticAccountKeys.map((k) => k.toBase58());
      if (keys[0] !== wallet || !tx.signatures[0]?.some((x) => x !== 0)) return bad("That transaction isn't signed by your wallet.", 403);
      if (!tx.message.compiledInstructions.some((ix) => keys[ix.programIdIndex] === PERPS_PROGRAM_ID)) return bad("That isn't a Jupiter Perps trade.");

      const txid = await executePerps(t.a === "open" ? "increase-position" : "decrease-position", b.tx);
      const status = await landed(txid);
      let recorded = false;
      if (status === "confirmed" && t.a === "open" && t.c) {
        const call = await resolveRef(t.c).catch(() => null);
        if (call?.stored) {
          const fill = await recordFill({
            id: txid.slice(0, 16), callId: call.stored.id, caller: call.position.by ?? "anon", wallet,
            venue: "jupiter", sizeUsd: t.s, venueFeeUsd: 0, feeUsd: 0, sig: txid,
          });
          recorded = !!fill;
        }
      }
      return NextResponse.json({ txid, status, recorded });
    }

    return bad("Unknown step.");
  } catch (e) {
    if (e instanceof PerpsApiError) return bad(perpsErrorText(e), e.status >= 500 ? 502 : 422);
    return bad("Couldn't reach Jupiter Perps.", 502);
  }
}
