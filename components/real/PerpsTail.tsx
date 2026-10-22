"use client";
// Jupiter Perps from the user's own wallet: more than 1.1x and up to 250x on SOL, ETH and BTC, $10 smallest margin,
// paid in USDC or SOL, with an optional target and stop that Jupiter's keepers execute. Our server builds each trade
// through Jupiter's Perps API (lib/jup/perpsApi.ts), the user signs it here, and the server hands it back to Jupiter.
// Open positions are listed with a Close button.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ConnectedStandardSolanaWallet } from "@privy-io/react-auth/solana";
import type { PerpsPay, PerpsPosition } from "@/lib/jup/perpsApi";
import { fmtPrice, fmtUsd } from "@/lib/position";
import { api, errText, useSigner, type Auth, type Sign } from "./client";

export const PERPS_MIN_MARGIN = 10;
export const PERPS_OPEN_FEE = 0.0006; // Jupiter: 0.06% of size to open, the same to close, plus hourly borrow
const SOL_FLOOR = 0.003; // below this the wallet can't pay an open's network fee and account rent

export interface Balances { sol: number; usdc: number; jupusd: number }
export interface PerpsState { positions: PerpsPosition[] | null; balances: Balances | null; error: string | null }
export type PerpsStage = "idle" | "build" | "sign" | "send" | "done" | "error";
interface Built { tx: string; ticket: string; sizeUsd: number; feeUsd: number; entry: number | null; liq: number | null; receiveUsd: number | null; solNeeded: number }
export interface PerpsDone { txid: string; status: "confirmed" | "pending" | "failed"; sizeUsd: number; receiveUsd: number | null }

/** The wallet's Perps positions and balances, read every 10 seconds and after each trade. */
export function usePerps(address: string | undefined, auth: Auth) {
  const authRef = useRef(auth);
  authRef.current = auth;
  const [state, setState] = useState<PerpsState | null>(null);
  const refresh = useCallback(async () => {
    if (!address) return;
    try {
      setState(await api<PerpsState>(() => authRef.current(), `/api/real/perps?wallet=${address}`));
    } catch (e) {
      setState((s) => ({ positions: s?.positions ?? null, balances: s?.balances ?? null, error: errText(e) }));
    }
  }, [address]);
  useEffect(() => {
    setState(null);
    refresh();
    const t = setInterval(refresh, 10_000);
    return () => clearInterval(t);
  }, [refresh]);
  return { state, refresh };
}
export type Perps = ReturnType<typeof usePerps>;

/** USDC when the wallet holds the margin in USDC, otherwise SOL. */
export const perpsPay = (bal: Balances | null | undefined, margin: number): PerpsPay => (!bal || bal.usdc >= margin ? "USDC" : "SOL");

export interface PerpsOpenArgs {
  auth: Auth; sign: Sign; wallet: string; bal: Balances; coin: string; side: 1 | -1; leverage: number; margin: number;
  pay: PerpsPay; solPrice: number | null; tp: number | null; sl: number | null; callId?: string; onStage: (s: PerpsStage) => void;
}

async function execute(a: { auth: Auth; sign: Sign; wallet: string; onStage: (s: PerpsStage) => void }, b: Built) {
  a.onStage("sign");
  const tx = await a.sign(b.tx);
  a.onStage("send");
  return api<{ txid: string; status: PerpsDone["status"] }>(a.auth, "/api/real/perps/trade", { step: "execute", wallet: a.wallet, tx, ticket: b.ticket });
}

/** Check the wallet, build, sign, send. Throws a message for the user when something is missing. */
export async function openPerps(a: PerpsOpenArgs): Promise<PerpsDone> {
  const { bal, margin } = a;
  if (margin < PERPS_MIN_MARGIN) throw new Error(`Jupiter Perps needs at least $${PERPS_MIN_MARGIN} of margin for a new position.`);
  if (bal.sol < SOL_FLOOR) throw new Error(`The wallet has ${bal.sol.toFixed(4)} SOL. Add about 0.02 SOL for network fees and Jupiter's account rent.`);
  let amount: bigint;
  let solSpent = 0;
  if (a.pay === "USDC") {
    if (bal.usdc < margin) throw new Error(`Not enough USDC: $${margin} margin, ${bal.usdc.toFixed(2)} USDC in the wallet.`);
    amount = BigInt(Math.floor(margin * 1e6));
  } else {
    if (!a.solPrice) throw new Error("No SOL price yet.");
    solSpent = margin / a.solPrice;
    if (bal.sol - solSpent < SOL_FLOOR) throw new Error(`Not enough SOL: $${margin} is ${solSpent.toFixed(4)} SOL plus fees, ${bal.sol.toFixed(4)} SOL in the wallet.`);
    amount = BigInt(Math.ceil(solSpent * 1e9));
  }
  a.onStage("build");
  const b = await api<Built>(a.auth, "/api/real/perps/trade", {
    step: "build", wallet: a.wallet, action: "open", coin: a.coin, side: a.side, leverage: a.leverage,
    pay: a.pay, amount: amount.toString(), tp: a.tp, sl: a.sl, callId: a.callId,
  });
  if (bal.sol - solSpent < b.solNeeded) {
    throw new Error(`This open needs ${b.solNeeded.toFixed(4)} SOL for the network fee and account rent${a.tp || a.sl ? " (the target and stop are accounts too)" : ""}. The wallet has ${(bal.sol - solSpent).toFixed(4)} SOL to spare. Add a little SOL.`);
  }
  const r = await execute(a, b);
  return { ...r, sizeUsd: b.sizeUsd, receiveUsd: null };
}

export async function closePerps(a: { auth: Auth; sign: Sign; wallet: string; position: string; onStage: (s: PerpsStage) => void }): Promise<PerpsDone> {
  a.onStage("build");
  const b = await api<Built>(a.auth, "/api/real/perps/trade", { step: "build", wallet: a.wallet, action: "close", position: a.position });
  const r = await execute(a, b);
  return { ...r, sizeUsd: b.sizeUsd, receiveUsd: b.receiveUsd };
}

export function PerpsPositions({ wallet, auth, perps, prices }: { wallet: ConnectedStandardSolanaWallet; auth: Auth; perps: Perps; prices: Record<string, number> }) {
  const sign = useSigner(wallet);
  const { state, refresh } = perps;
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; warn: boolean; sig?: string } | null>(null);
  const positions = state?.positions ?? [];
  if (!positions.length && !msg && !state?.error) return null;

  async function close(p: PerpsPosition) {
    setBusy(p.address); setMsg(null);
    try {
      const r = await closePerps({ auth, sign, wallet: wallet.address, position: p.address, onStage: () => {} });
      setMsg(r.status === "confirmed" ? { text: `Closed. About $${(r.receiveUsd ?? 0).toFixed(2)} USDC is back in your wallet.`, warn: false, sig: r.txid }
        : r.status === "failed" ? { text: "The close failed on-chain. The position is still open; try again.", warn: true, sig: r.txid }
        : { text: "Close sent. Solana hasn't confirmed it yet; the list updates when it does.", warn: false, sig: r.txid });
    } catch (e) {
      setMsg({ text: errText(e), warn: true });
    } finally {
      setBusy(null);
      refresh();
    }
  }

  return (
    <div className="rt-positions">
      <h3 className="rt-sub">Your Jupiter Perps positions</h3>
      {positions.map((p) => {
        const price = prices[p.coin];
        // Jupiter's PnL is after fees at its last mark; move it with the live price between reads.
        const pnl = price ? p.pnlUsd + (p.side * (price - p.mark) * p.sizeUsd) / p.entry : p.pnlUsd;
        return (
          <div className="rt-pos" key={p.address}>
            <span>
              <b>{p.coin} {p.side === 1 ? "long" : "short"} {+p.leverage.toFixed(1)}x</b>{" "}
              <span className="muted">${p.marginUsd.toFixed(2)} margin, entry {fmtPrice(p.entry)}, liq {fmtPrice(p.liq)}{p.tp ? `, target ${fmtPrice(p.tp)}` : ""}{p.sl ? `, stop ${fmtPrice(p.sl)}` : ""}</span>
            </span>
            <span className={`num ${pnl >= 0 ? "up" : "down"}`}>{fmtUsd(pnl)}</span>
            <button type="button" className="btn ghost sm" disabled={!!busy} onClick={() => close(p)}>{busy === p.address ? "Closing…" : "Close"}</button>
          </div>
        );
      })}
      {state?.error && <div className="note warn">{state.error}</div>}
      {msg && (
        <div className={`note ${msg.warn ? "warn" : ""}`}>
          {msg.text}{msg.sig && <> <a href={`https://solscan.io/tx/${msg.sig}`} target="_blank" rel="noreferrer">View transaction</a></>}
        </div>
      )}
    </div>
  );
}
