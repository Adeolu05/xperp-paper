"use client";
// Tail for real on Jupiter YOLO: 500x to 1,000x on SOL, BTC and ETH from the user's own wallet. Our server builds
// each trade through Jupiter's YOLO backend, the user signs it here, and the server hands it back to Jupiter
// (lib/jup/yolo.ts). Margin is JupUSD: when the wallet holds less, the rest is swapped from USDC or SOL through
// Jupiter Ultra first, which is a second signature. YOLO has no stop or target, so open positions are listed
// here with a Close button.
import { useCallback, useEffect, useRef, useState } from "react";
import { useSignTransaction, type ConnectedStandardSolanaWallet } from "@privy-io/react-auth/solana";
import type { House, YoloPosition } from "@/lib/jup/yolo";
import { JUPUSD_MINT, SOL_MINT, USDC_MINT } from "@/lib/jup/markets";
import { fmtPrice, fmtUsd, liqPrice, pnlUsd, YOLO_MAX, YOLO_MIN } from "@/lib/position";

export interface YoloState { house: House; positions: YoloPosition[]; queuedUsd: number; balances: { sol: number; usdc: number; jupusd: number } }
type Pay = "JupUSD" | "USDC" | "SOL";
type Stage = "idle" | "swap" | "sign" | "send" | "done" | "error";
type Auth = () => Promise<string | null>;
type Sign = (txBase64: string) => Promise<string>;
interface Executed { status: "Processing" | "Completed" | "Failed"; txid: string; error: string | null; sizeUsd: number | null }

const ULTRA = "https://lite-api.jup.ag/ultra/v1";
const LEVERAGES = Array.from({ length: (YOLO_MAX - YOLO_MIN) / 100 + 1 }, (_, i) => YOLO_MIN + i * 100);
const CLOSE_AFTER_MS = 15_000; // Jupiter: a YOLO position can't be closed in its first 15 seconds
const OPEN_SOL = 0.0015; // an open uses 0.00127 SOL in fees and account rent
const SOL_RESERVE = 0.01; // kept in the wallet when paying with SOL
const SWAP_PAD = 1.01; // swap 1% over the shortfall to cover price impact

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toB64 = (b: Uint8Array) => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

async function api<T>(auth: Auth, path: string, body?: unknown): Promise<T> {
  const token = await auth();
  const r = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "Request failed.");
  return j as T;
}

/** Build on our server, sign here, send through our server to Jupiter. */
async function trade(auth: Auth, sign: Sign, build: Record<string, unknown>, extra: Record<string, unknown>, onSigned: () => void): Promise<Executed> {
  const b = await api<{ tx: string; buildToken: string; positionId: string | null }>(auth, "/api/real/yolo/trade", { step: "build", ...build });
  const tx = await sign(b.tx);
  onSigned();
  return api<Executed>(auth, "/api/real/yolo/trade", { step: "execute", wallet: build.wallet, tx, buildToken: b.buildToken, positionId: b.positionId, ...extra });
}

async function swapToJupusd(sign: Sign, taker: string, from: "USDC" | "SOL", amount: bigint): Promise<void> {
  const q = new URLSearchParams({ inputMint: from === "USDC" ? USDC_MINT : SOL_MINT, outputMint: JUPUSD_MINT, amount: amount.toString(), taker });
  const o = await fetch(`${ULTRA}/order?${q}`).then((r) => r.json()).catch(() => null);
  if (!o?.transaction) throw new Error(o?.errorMessage ?? o?.error ?? "No swap route to JupUSD for this amount.");
  const signedTransaction = await sign(o.transaction);
  const x = await fetch(`${ULTRA}/execute`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ signedTransaction, requestId: o.requestId }) })
    .then((r) => r.json()).catch(() => null);
  if (x?.status !== "Success") throw new Error(`The swap to JupUSD failed${x?.error ? `: ${x.error}` : "."}`);
}

function useSigner(wallet: ConnectedStandardSolanaWallet): Sign {
  const { signTransaction } = useSignTransaction();
  return async (b64) => toB64((await signTransaction({ transaction: fromB64(b64), wallet, chain: "solana:mainnet" })).signedTransaction);
}

/** The wallet's YOLO state, read every 10 seconds and after each trade. */
export function useYolo(address: string | undefined, auth: Auth) {
  const authRef = useRef(auth);
  authRef.current = auth;
  const [state, setState] = useState<YoloState | null>(null);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    if (!address) return;
    try {
      setState(await api<YoloState>(() => authRef.current(), `/api/real/yolo?wallet=${address}`));
      setError("");
    } catch (e) {
      setError(errText(e));
    }
  }, [address]);
  useEffect(() => {
    setState(null);
    refresh();
    const t = setInterval(refresh, 10_000);
    return () => clearInterval(t);
  }, [refresh]);
  return { state, error, refresh };
}
type Yolo = ReturnType<typeof useYolo>;

interface OpenProps {
  callId: string; coin: string; side: 1 | -1; callLev: number; sideControl: React.ReactNode;
  wallet: ConnectedStandardSolanaWallet; auth: Auth; yolo: Yolo; price: number | null; solPrice: number | null;
}

export function YoloOpen({ callId, coin, side, callLev, sideControl, wallet, auth, yolo, price, solPrice }: OpenProps) {
  const sign = useSigner(wallet);
  const { state, refresh } = yolo;
  const [margin, setMargin] = useState(10);
  const [lev, setLev] = useState(callLev >= YOLO_MIN ? Math.min(YOLO_MAX, Math.round(callLev / 100) * 100) : YOLO_MIN);
  const [payPick, setPay] = useState<Pay | null>(null);
  const [stage, setStage] = useState<Stage>("idle");
  const [msg, setMsg] = useState("");
  const [sig, setSig] = useState("");

  const bal = state?.balances;
  const short = bal ? Math.max(0, margin - bal.jupusd) : 0;
  const pay: Pay = payPick ?? (!bal || short === 0 ? "JupUSD" : bal.usdc >= short * SWAP_PAD ? "USDC" : "SOL");
  const size = margin * lev;
  const bust = price ? liqPrice({ s: side, e: price, l: lev }) : null;
  const minMargin = state?.house.minMarginUsd ?? 5;
  const blocked = !state ? null
    : state.house.paused ? "Jupiter has paused YOLO trading."
    : margin < minMargin ? `The smallest margin is ${minMargin} JupUSD.`
    : size > 1_000_000 ? "YOLO positions go up to $1,000,000 in size."
    : null;

  async function open() {
    if (!bal || !price) return;
    try {
      setMsg(""); setSig("");
      if (bal.sol < OPEN_SOL) throw new Error(`Add some SOL for fees first: an open uses about ${OPEN_SOL} SOL.`);
      if (short > 0) {
        if (pay === "JupUSD") throw new Error(`Your wallet has ${bal.jupusd.toFixed(2)} JupUSD. Pay with USDC or SOL to swap the rest.`);
        let amount: bigint;
        if (pay === "USDC") {
          if (bal.usdc < short * SWAP_PAD) throw new Error(`Not enough USDC: ${(short * SWAP_PAD).toFixed(2)} needed, ${bal.usdc.toFixed(2)} in the wallet.`);
          amount = BigInt(Math.ceil(short * SWAP_PAD * 1e6));
        } else {
          if (!solPrice) throw new Error("No SOL price yet.");
          const sol = (short * SWAP_PAD) / solPrice;
          if (bal.sol - sol < SOL_RESERVE) throw new Error(`Not enough SOL: ${(sol + SOL_RESERVE).toFixed(4)} needed (${SOL_RESERVE} stays for fees), ${bal.sol.toFixed(4)} in the wallet.`);
          amount = BigInt(Math.ceil(sol * 1e9));
        }
        setStage("swap");
        await swapToJupusd(sign, wallet.address, pay, amount);
      }
      setStage("sign");
      const r = await trade(auth, sign, { wallet: wallet.address, action: "open", coin, side, leverage: lev, margin }, { callId }, () => setStage("send"));
      setSig(r.txid);
      if (r.status === "Failed") throw new Error(`Jupiter didn't fill it: ${r.error ?? "failed"}.`);
      setStage("done");
      setMsg(r.status === "Completed"
        ? `Open: ${coin} ${side === 1 ? "long" : "short"} ${lev.toLocaleString()}x, size $${(r.sizeUsd ?? size).toLocaleString()}. You can close it 15 seconds after the open, below.`
        : "Sent. Still waiting on Jupiter; it shows below once it lands.");
    } catch (e) {
      setStage("error");
      setMsg(errText(e));
    } finally {
      refresh();
    }
  }

  const busy = stage === "swap" || stage === "sign" || stage === "send";
  const label = stage === "swap" ? "Sign the swap to JupUSD…" : stage === "sign" ? "Sign in your wallet…" : stage === "send" ? "Sending to Jupiter…"
    : `Open ${side === 1 ? "long" : "short"} ${coin} ${lev.toLocaleString()}x for $${size.toLocaleString()}`;
  return (
    <>
      <div className="rt-grid">
        {sideControl}
        <label>Margin, JupUSD
          <input type="number" min={minMargin} step={5} value={margin} onChange={(e) => setMargin(Math.max(0, Number(e.target.value) || 0))} />
        </label>
        <label>Leverage
          <select value={lev} onChange={(e) => setLev(Number(e.target.value))}>
            {LEVERAGES.map((l) => <option key={l} value={l}>{l.toLocaleString()}x</option>)}
          </select>
        </label>
        <label>Pay with
          <div className="seg three">
            {(["JupUSD", "USDC", "SOL"] as Pay[]).map((p) => <button key={p} type="button" className={pay === p ? "on" : ""} onClick={() => setPay(p)}>{p}</button>)}
          </div>
        </label>
      </div>
      <dl className="summary">
        <div><dt>Size</dt><dd className="num">${size.toLocaleString()}</dd></div>
        <div><dt>Entry (approx.)</dt><dd className="num">{price ? fmtPrice(price) : "…"}</dd></div>
        <div><dt>Bust price</dt><dd className="num down">{bust ? fmtPrice(bust) : "…"}</dd></div>
        <div><dt>Move to bust</dt><dd className="num">{+(100 / lev).toFixed(3)}%</dd></div>
        <div><dt>JupUSD in wallet</dt><dd className="num">{bal ? bal.jupusd.toFixed(2) : "…"}</dd></div>
        <div><dt>SOL in wallet</dt><dd className="num">{bal ? bal.sol.toFixed(4) : "…"}</dd></div>
      </dl>
      {short > 0 && pay !== "JupUSD" && (
        <p className="fine">The wallet has {bal?.jupusd.toFixed(2)} JupUSD, so ${(short * SWAP_PAD).toFixed(2)} of {pay} is swapped to JupUSD first through Jupiter Ultra. That is a second signature.</p>
      )}
      <p className="fine">YOLO fills at Jupiter&apos;s Pyth price about 2 seconds after you sign, not at this card&apos;s price. There is no stop or target: you close it below, 15 seconds after the open at the earliest. A loss follows the move until the bust price, which takes the whole margin. A win pays less than the move (Jupiter&apos;s payout curve and a 2% win fee). This is real money.</p>
      <div className="rt-row">
        <button type="button" className={`btn ${side === 1 ? "side-long" : "side-short"}`} disabled={busy || !price || !bal || !!blocked} onClick={open}>{label}</button>
        {sig && <a className="muted" href={`https://solscan.io/tx/${sig}`} target="_blank" rel="noreferrer">View transaction</a>}
      </div>
      {(blocked || msg) && <div className={`note ${blocked || stage === "error" ? "warn" : ""}`}>{blocked ?? msg}</div>}
    </>
  );
}

export function YoloPositions({ wallet, auth, yolo, prices }: { wallet: ConnectedStandardSolanaWallet; auth: Auth; yolo: Yolo; prices: Record<string, number> }) {
  const sign = useSigner(wallet);
  const { state, error, refresh } = yolo;
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; warn: boolean } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const positions = state?.positions ?? [];
  useEffect(() => {
    if (!positions.length) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [positions.length]);
  if (!positions.length && !state?.queuedUsd && !error && !msg) return null;

  async function close(p: YoloPosition) {
    setBusy(p.id); setMsg(null);
    try {
      const r = await trade(auth, sign, { wallet: wallet.address, action: "close", coin: p.coin, position: p.address }, {}, () => {});
      setMsg(r.status === "Completed" ? { text: "Closed. What is left of the margin, plus any profit, is back in your wallet as JupUSD.", warn: false }
        : r.status === "Failed" ? { text: `Jupiter didn't close it: ${r.error ?? "failed"}. Try again.`, warn: true }
        : { text: "Close sent. Still waiting on Jupiter.", warn: false });
    } catch (e) {
      setMsg({ text: errText(e), warn: true });
    } finally {
      setBusy(null);
      refresh();
    }
  }

  return (
    <div className="rt-positions">
      <h3 className="rt-sub">Your YOLO positions</h3>
      {positions.map((p) => {
        const price = prices[p.coin];
        const pnl = price ? pnlUsd({ s: p.side, e: p.entry, l: p.leverage, m: p.marginUsd }, price) : null;
        const wait = Math.ceil((p.openedAt + CLOSE_AFTER_MS - now) / 1000);
        return (
          <div className="rt-pos" key={p.id}>
            <span><b>{p.coin} {p.side === 1 ? "long" : "short"} {p.leverage.toLocaleString()}x</b> <span className="muted">${p.marginUsd.toLocaleString()} margin, entry {fmtPrice(p.entry)}</span></span>
            <span className={`num ${pnl == null ? "" : pnl >= 0 ? "up" : "down"}`}>{pnl == null ? "…" : fmtUsd(pnl)}</span>
            <button type="button" className="btn ghost sm" disabled={!!busy || wait > 0} onClick={() => close(p)}>
              {busy === p.id ? "Closing…" : wait > 0 ? `Close in ${wait}s` : "Close"}
            </button>
          </div>
        );
      })}
      {state?.queuedUsd ? <p className="fine">Jupiter&apos;s House owes you ${state.queuedUsd.toFixed(2)} of profit. It pays in order as funds come in.</p> : null}
      {error && <div className="note warn">{error}</div>}
      {msg && <div className={`note ${msg.warn ? "warn" : ""}`}>{msg.text}</div>}
    </div>
  );
}
