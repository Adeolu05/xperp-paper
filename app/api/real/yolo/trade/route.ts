// POST /api/real/yolo/trade
//   { step: "build", wallet, action: "open", coin, side, leverage, margin, callId? } -> { tx, buildToken, positionId, ticket }
//   { step: "build", wallet, action: "close", coin, position }                     -> { tx, buildToken, ticket }
//   { step: "execute", wallet, tx, buildToken, ticket }                            -> { status, txid, error, sizeUsd, recorded }
// The ticket is our signed note of what was built (wallet, action, position id and the call being tailed), so
// execute can't be told to credit a different call.
// The user signs between the two steps in the browser; this route never sees a key. Before handing a signed
// transaction to Jupiter, execute checks that one of this user's wallets pays for and signed it and that it only
// calls the YOLO program. A landed open made from a call goes into the fee ledger with the size Jupiter reports
// for the position (fee 0 for the alpha).
import { NextResponse } from "next/server";
import { ComputeBudgetProgram, VersionedTransaction } from "@solana/web3.js";
import { realUser } from "@/lib/real";
import { resolveRef } from "@/lib/resolve";
import { recordFill } from "@/lib/ledger";
import { buildClose, buildOpen, executeAndWait, positionSize, YOLO_PROGRAM_ID, YoloApiError, yoloErrorText } from "@/lib/jup/yolo";
import { YOLO_COINS, type YoloCoin } from "@/lib/jup/markets";
import { hasYolo, YOLO_MAX, YOLO_MIN } from "@/lib/position";
import { readData, signData } from "@/lib/token";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface Body {
  step?: string; wallet?: string; action?: string; coin?: string; side?: number; leverage?: number; margin?: number;
  position?: string; tx?: string; buildToken?: string; callId?: string; ticket?: string;
}
interface Ticket { w: string; a: "open" | "close"; c: string | null; p: string | null; x: number }
const TICKET = "yolo-ticket";
const TICKET_MS = 120_000;

const bad = (error: string, status = 422) => NextResponse.json({ error }, { status });
const isAddress = (s: unknown): s is string => typeof s === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
const ALLOWED_PROGRAMS = new Set([YOLO_PROGRAM_ID, ComputeBudgetProgram.programId.toBase58()]);

export async function POST(req: Request) {
  const me = await realUser(req);
  if (!me) return bad("Sign in first.", 401);
  const b = (await req.json().catch(() => ({}))) as Body;
  const wallet = b.wallet ?? "";
  if (!me.wallets.includes(wallet)) return bad("That wallet isn't linked to your account.", 403);

  try {
    if (b.step === "build") {
      const coin = (b.coin ?? "").toUpperCase();
      if (!YOLO_COINS.includes(coin)) return bad("YOLO trades SOL, BTC and ETH.");
      if (b.action === "close") {
        if (!isAddress(b.position)) return bad("Which position?");
        const built = await buildClose(wallet, coin as YoloCoin, b.position);
        const ticket = signData(TICKET, { w: wallet, a: "close", c: null, p: null, x: Date.now() + TICKET_MS } satisfies Ticket);
        return NextResponse.json({ ...built, ticket });
      }
      if (b.action !== "open") return bad("Unknown action.");
      const side = b.side === 1 || b.side === -1 ? b.side : null;
      const lev = Number(b.leverage);
      const margin = Number(b.margin);
      if (!side) return bad("Long or short?");
      if (!hasYolo(coin) || !(lev >= YOLO_MIN && lev <= YOLO_MAX && lev % 100 === 0)) return bad("YOLO leverage is 500x to 1,000x in steps of 100x.");
      if (!(margin > 0) || margin * lev > 1_000_000) return bad("YOLO positions go up to $1,000,000 in size.");
      let callId: string | null = null;
      if (b.callId) {
        const call = await resolveRef(b.callId).catch(() => null);
        callId = call?.stored?.id ?? null;
      }
      const built = await buildOpen(wallet, coin as YoloCoin, side, lev, margin);
      const ticket = signData(TICKET, { w: wallet, a: "open", c: callId, p: built.positionId, x: Date.now() + TICKET_MS } satisfies Ticket);
      return NextResponse.json({ ...built, ticket });
    }

    if (b.step === "execute") {
      if (typeof b.tx !== "string" || typeof b.buildToken !== "string" || typeof b.ticket !== "string") return bad("tx, buildToken and ticket required");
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
      if (!programs.includes(YOLO_PROGRAM_ID) || programs.some((p) => !ALLOWED_PROGRAMS.has(p))) return bad("That isn't a YOLO trade.");

      const state = await executeAndWait(b.tx, b.buildToken);
      let sizeUsd: number | null = null;
      let recorded = false;
      if (state.status === "Completed" && t.a === "open" && t.c && t.p) {
        const call = await resolveRef(t.c).catch(() => null);
        sizeUsd = await positionSize(wallet, t.p).catch(() => null);
        if (call?.stored && sizeUsd) {
          const fill = await recordFill({
            id: state.txid.slice(0, 16), callId: call.stored.id, caller: call.position.by ?? "anon", wallet,
            venue: "jupiter-yolo", sizeUsd, venueFeeUsd: 0, feeUsd: 0, sig: state.txid,
          });
          recorded = !!fill;
        }
      }
      return NextResponse.json({ status: state.status, txid: state.txid, error: state.error, sizeUsd, recorded });
    }

    return bad("Unknown step.");
  } catch (e) {
    if (e instanceof YoloApiError) return bad(yoloErrorText(e.code), e.status >= 500 ? 502 : 422);
    return bad("Couldn't reach Jupiter YOLO.", 502);
  }
}
