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
import { buildPerpsClose, buildPerpsOpen, executePerps, perpsPositions, PERPS_MAX_LEVERAGE, PERPS_PROGRAM_ID, PerpsApiError, perpsErrorText, type PerpsCoin } from "@/lib/jup/perpsApi";
import { JUP_COINS } from "@/lib/jup/markets";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface Body {
  step?: string; wallet?: string; action?: string; coin?: string; side?: number; leverage?: number; pay?: string; amount?: string;
  tp?: number | null; sl?: number | null; callId?: string; position?: string; tx?: string; ticket?: string;
}
interface Ticket { w: string; a: "open" | "close"; s: number; c: string | null; p: string; b: number; x: number } // b: size the position had before this build
const TICKET = "perps-ticket";
// Programs a Jupiter Perps transaction may call. Anything else means the browser built its own transaction,
// and our server should not be the one relaying it to Jupiter's executor.
const ALLOWED_PROGRAMS = new Set([
  PERPS_PROGRAM_ID,
  "ComputeBudget111111111111111111111111111111",
  "11111111111111111111111111111111",            // system
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", // token
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", // token-2022
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", // associated token
  "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", // Jupiter swap, when paying with a token the position doesn't hold
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", // memo
]);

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
        const ticket = signData(TICKET, { w: wallet, a: "close", s: built.sizeUsd, c: null, p: built.position, b: 0, x: Date.now() + TICKET_MS } satisfies Ticket);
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
      // An open can add to a position that already exists; remember its size now so the fill is credited the difference.
      const before = await perpsPositions(wallet).then((ps) => ps.find((p) => p.address === built.position)?.sizeUsd ?? 0).catch(() => 0);
      const ticket = signData(TICKET, { w: wallet, a: "open", s: built.sizeUsd, c: callId, p: built.position, b: before, x: Date.now() + TICKET_MS } satisfies Ticket);
      return NextResponse.json({ ...built, ticket });
    }

    if (b.step === "execute") {
      if (typeof b.tx !== "string" || typeof b.ticket !== "string") return bad("tx and ticket required");
      const t = readData<Ticket>(TICKET, b.ticket);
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
      const programs = tx.message.compiledInstructions.map((ix) => keys[ix.programIdIndex]);
      if (!programs.includes(PERPS_PROGRAM_ID)) return bad("That isn't a Jupiter Perps trade.");
      // Programs outside the list are logged always and refused once PERPS_STRICT_PROGRAMS=1. Run
      // scripts/perps-programs.ts against a real build first so the list is known to cover Jupiter's transactions.
      const stranger = programs.find((p) => !ALLOWED_PROGRAMS.has(p));
      if (stranger) {
        console.warn(`perps execute: program ${stranger} is not on the allow-list (transaction from ${wallet})`);
        if (process.env.PERPS_STRICT_PROGRAMS === "1") return bad("That transaction calls a program a Perps trade never needs.");
      }

      const txid = await executePerps(t.a === "open" ? "increase-position" : "decrease-position", b.tx);
      const status = await landed(txid);
      let recorded = false;
      if (status === "confirmed" && t.a === "open" && t.c) {
        const call = await resolveRef(t.c).catch(() => null);
        if (call?.stored) {
          // Record what landed, not what was quoted: the growth of the position Jupiter now reports for this
          // wallet since the build. Capped near the quote so a stale read can't over-credit; the quote is the
          // fallback while Jupiter's keeper is still filling the request.
          const now = await perpsPositions(wallet).then((ps) => ps.find((p) => p.address === t.p)?.sizeUsd ?? null).catch(() => null);
          const grew = now != null ? now - t.b : 0;
          const sizeUsd = grew > 0 ? Math.min(grew, t.s * 1.05) : t.s;
          const fill = await recordFill({
            id: txid.slice(0, 16), callId: call.stored.id, caller: call.position.by ?? "anon", wallet,
            venue: "jupiter", sizeUsd, venueFeeUsd: 0, feeUsd: 0, sig: txid,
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
