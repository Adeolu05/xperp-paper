"use client";
// The real-money half of /trade. The form above it (market, side, leverage, margin, target, stop) is shared with
// paper; this part signs the user in (X, which makes a Privy wallet, or Phantom, Solflare, Backpack), shows the
// wallet's address and balances with Add funds, opens the trade from that wallet (Jupiter Perps up to 250x,
// Jupiter YOLO from 500x) and lists open positions with Close. Once a trade lands, Terminal makes the call card.
import { useEffect, useRef, useState } from "react";
import { useAddFunds, usePrivy } from "@privy-io/react-auth";
import type { PerpsPay } from "@/lib/jup/perpsApi";
import { JUP_COINS, USDC_MINT } from "@/lib/jup/markets";
import { useLivePrices } from "@/lib/live";
import { isYolo } from "@/lib/position";
import { errText, useSigner } from "./client";
import { openPerps, PERPS_MIN_MARGIN, PerpsPositions, perpsPay, usePerps } from "./PerpsTail";
import { openYolo, useYolo, YoloPositions, yoloPay, type YoloPay } from "./YoloTail";
import { shortAddr, useLinkedWallets } from "./wallets";

export interface RealAction { label: string; disabled: boolean; tone: string; run: () => void }
export interface RealOrder { coin: string; side: 1 | -1; leverage: number; margin: number; tp: number | null; sl: number | null }
export interface RealOpened extends RealOrder { txid: string; auth: string | null }
export interface RealTicketProps {
  coin: string; side: 1 | -1; leverage: number; margin: number; tp: number | null; sl: number | null;
  canOpen: boolean; // the form above has no errors
  tailRef?: string; // the call this trade tails or fades, credited in the fee ledger
  opened: boolean;
  onOpened: (o: RealOpened) => Promise<string | null>; // makes the call card for the order that was sent; an error to show, or null
  onReset: () => void;
  onAction: (a: RealAction) => void; // the sticky bar on phones runs the same action
  onHandle: (handle: string) => void;
}

type Stage = "idle" | "build" | "swap" | "sign" | "send" | "done" | "error";
const SOLANA_MAINNET = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
const SOL_FEES = 0.003; // under this the wallet can't pay an open's fees
const SOL_KEEP = 0.01; // SOL left in the wallet when counting what it can spend
const STAGE_LABEL: Partial<Record<Stage, string>> = {
  build: "Getting Jupiter's quote…", swap: "Sign the swap to JupUSD…", sign: "Sign in your wallet…", send: "Sending to Jupiter…",
};

export default function RealTicketInner(p: RealTicketProps) {
  const { ready, authenticated, login, connectWallet, linkWallet, user, getAccessToken } = usePrivy();
  const { usable, offline } = useLinkedWallets();
  const { addFunds } = useAddFunds();
  const [picked, setPicked] = useState<string | null>(null);
  const w = usable.find((u) => u.wallet.address === picked) ?? usable[0];
  const wallet = w?.wallet;
  const address = authenticated ? wallet?.address : undefined;
  const sign = useSigner(wallet);
  const perps = usePerps(address, getAccessToken);
  const yolo = useYolo(address, getAccessToken);
  const { prices } = useLivePrices([...JUP_COINS]);
  const solPrice = prices.SOL ?? null;

  const [payPick, setPay] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>("idle");
  const [msg, setMsg] = useState("");
  const [sig, setSig] = useState("");
  const [copied, setCopied] = useState(false);
  const [fundNote, setFundNote] = useState(false);

  const handle = user?.twitter?.username;
  const { onHandle } = p;
  useEffect(() => { if (handle) onHandle(handle); }, [handle, onHandle]);

  const yoloMode = isYolo({ l: p.leverage });
  const bal = perps.state?.balances ?? yolo.state?.balances ?? null;
  const pays: string[] = yoloMode ? ["JupUSD", "USDC", "SOL"] : ["USDC", "SOL"];
  const pay = payPick && pays.includes(payPick) ? payPick : yoloMode ? yoloPay(bal ?? undefined, p.margin) : perpsPay(bal, p.margin);
  const minMargin = yoloMode ? (yolo.state?.house.minMarginUsd ?? 5) : PERPS_MIN_MARGIN;
  const spendable = bal ? bal.usdc + (yoloMode ? bal.jupusd : 0) + Math.max(0, bal.sol - SOL_KEEP) * (solPrice ?? 0) : 0;
  const needFunds = !!bal && (bal.sol < SOL_FEES || spendable < p.margin);
  const busy = stage === "build" || stage === "swap" || stage === "sign" || stage === "send";
  const blocked = p.margin < minMargin ? `The smallest margin for ${yoloMode ? "Jupiter YOLO" : "Jupiter Perps"} is $${minMargin}.`
    : yoloMode && yolo.state?.house.paused ? "Jupiter has paused YOLO trading."
    : null;

  async function open() {
    if (!wallet || !bal) return;
    // The order as it was sent, so edits to the form while the wallet asks don't change the card.
    const o: RealOrder = { coin: p.coin, side: p.side, leverage: p.leverage, margin: p.margin, tp: yoloMode ? null : p.tp, sl: yoloMode ? null : p.sl };
    setMsg(""); setSig(""); setFundNote(false);
    try {
      let txid: string;
      let sizeUsd: number | null;
      if (yoloMode) {
        const r = await openYolo({
          auth: getAccessToken, sign, wallet: wallet.address, bal, coin: o.coin, side: o.side, leverage: o.leverage,
          margin: o.margin, pay: pay as YoloPay, solPrice, callId: p.tailRef, onStage: setStage,
        });
        txid = r.txid; sizeUsd = r.sizeUsd;
        setSig(txid);
        if (r.status !== "Completed") { setStage("done"); setMsg("Sent. Jupiter hasn't confirmed the fill yet; the position shows below once it lands."); return; }
      } else {
        const r = await openPerps({
          auth: getAccessToken, sign, wallet: wallet.address, bal, coin: o.coin, side: o.side, leverage: o.leverage,
          margin: o.margin, pay: pay as PerpsPay, solPrice, tp: o.tp, sl: o.sl, callId: p.tailRef, onStage: setStage,
        });
        txid = r.txid; sizeUsd = r.sizeUsd;
        setSig(txid);
        if (r.status === "failed") throw new Error("The open failed on-chain. Nothing was opened.");
        if (r.status === "pending") { setStage("done"); setMsg("Sent. Solana hasn't confirmed it yet; the position shows below once it lands."); return; }
      }
      const cardError = await p.onOpened({ ...o, txid, auth: await getAccessToken() });
      setStage("done");
      const what = `${o.coin} ${o.side === 1 ? "long" : "short"} ${o.leverage.toLocaleString("en-US")}x${sizeUsd ? `, size $${sizeUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : ""}`;
      setMsg(cardError ? `Open on Jupiter: ${what}. The card couldn't be made: ${cardError}` : `Open on Jupiter: ${what}. Your card is ready to post.`);
    } catch (e) {
      setStage("error");
      setMsg(errText(e));
    } finally {
      perps.refresh();
      yolo.refresh();
    }
  }

  async function fund() {
    if (!wallet) return;
    setFundNote(false);
    try {
      await addFunds({ destination: { address: wallet.address, chain: SOLANA_MAINNET, asset: USDC_MINT }, fiat: {}, crypto: {} });
    } catch {
      setFundNote(true);
    } finally {
      perps.refresh();
    }
  }

  async function copy() {
    if (!wallet) return;
    await navigator.clipboard.writeText(wallet.address).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const sideWord = p.side === 1 ? "long" : "short";
  const action: RealAction =
    !ready ? { label: "Loading your wallet…", disabled: true, run: () => {}, tone: "ghost" }
    : !authenticated ? { label: "Sign in to trade", disabled: false, run: () => login(), tone: "" }
    : !wallet ? (offline.length
      ? { label: `Connect ${shortAddr(offline[0])}`, disabled: false, run: () => connectWallet({ walletChainType: "solana-only" }), tone: "" }
      : { label: "Setting up your wallet…", disabled: true, run: () => {}, tone: "ghost" })
    : p.opened ? { label: "Open another", disabled: false, run: p.onReset, tone: "ghost" }
    : busy ? { label: STAGE_LABEL[stage] ?? "Working…", disabled: true, run: () => {}, tone: `side-${sideWord}` }
    : needFunds && !blocked ? { label: "Add funds", disabled: false, run: fund, tone: "" }
    : { label: `Open ${sideWord} ${p.coin} ${p.leverage.toLocaleString("en-US")}x with $${p.margin.toLocaleString("en-US")}`, disabled: !p.canOpen || !bal || !!blocked, run: open, tone: `side-${sideWord}` };

  const runRef = useRef(action.run);
  runRef.current = action.run;
  const { onAction } = p;
  useEffect(() => { onAction({ label: action.label, disabled: action.disabled, tone: action.tone, run: () => runRef.current() }); }, [action.label, action.disabled, action.tone, onAction]);

  if (!ready) return <div className="realbox"><p className="muted">Loading your wallet…</p></div>;

  if (!authenticated) {
    return (
      <div className="realbox">
        <div className="rt-row">
          <button type="button" className="btn" onClick={() => login({ loginMethods: ["twitter"] })}>Sign in with X</button>
          <button type="button" className="btn ghost" onClick={() => login({ loginMethods: ["wallet"], walletChainType: "solana-only" })}>Connect wallet</button>
        </div>
        <p className="fine">Sign in with X and you get a Solana wallet to fund with USDC and a little SOL. Connect wallet trades from Phantom, Solflare or Backpack.</p>
      </div>
    );
  }

  if (!wallet) {
    return (
      <div className="realbox">
        {offline.length ? (
          <div className="rt-row">
            <button type="button" className="btn" onClick={() => connectWallet({ walletChainType: "solana-only" })}>Connect {shortAddr(offline[0])}</button>
            <span className="muted">Your wallet isn&apos;t connected in this browser. Unlock it and connect.</span>
          </div>
        ) : <p className="muted">Setting up your wallet…</p>}
      </div>
    );
  }

  const hasExtension = usable.some((u) => !u.embedded) || offline.length > 0;
  return (
    <div className="realbox">
      <div className="rt-wallet">
        <div className="rt-wline">
          <span><b>{w.label}</b> <span className="mono muted">{shortAddr(wallet.address)}</span></span>
          <span className="num">
            {bal ? <>{bal.usdc.toFixed(2)} USDC · {bal.sol.toFixed(4)} SOL{bal.jupusd > 0 ? ` · ${bal.jupusd.toFixed(2)} JupUSD` : ""}</> : "…"}
          </span>
        </div>
        <div className="rt-row">
          <button type="button" className="btn ghost sm" onClick={copy}>{copied ? "Copied" : "Copy address"}</button>
          <button type="button" className="btn ghost sm" onClick={fund}>Add funds</button>
          {usable.length > 1 && usable.map((u) => u.wallet.address !== wallet.address && (
            <button key={u.wallet.address} type="button" className="btn ghost sm" onClick={() => setPicked(u.wallet.address)}>Use {u.label} {shortAddr(u.wallet.address)}</button>
          ))}
          {!hasExtension && <button type="button" className="btn ghost sm" onClick={() => linkWallet({ walletChainType: "solana-only" })}>Link Phantom</button>}
        </div>
        {(needFunds || fundNote) && (
          <div className="note">
            {fundNote ? "Card funding isn't available right now. " : ""}Send USDC on Solana to this address, plus about 0.02 SOL for network fees:
            <code className="wm-addr">{wallet.address}</code>
          </div>
        )}
      </div>

      <div className="field">
        <label>Pay with</label>
        <div className={`seg pay${pays.length === 3 ? " three" : ""}`} role="group" aria-label="Pay with">
          {pays.map((x) => <button key={x} type="button" aria-pressed={pay === x} onClick={() => setPay(x)}>{x}</button>)}
        </div>
      </div>

      <p className="fine">
        {yoloMode
          ? "Jupiter YOLO fills at Jupiter's Pyth price about 2 seconds after you sign. No target or stop: close it below, 15 seconds after the open at the earliest. A win pays less than the move (Jupiter's payout curve and a 2% win fee). You can lose the whole margin."
          : "Jupiter Perps fills at Jupiter's oracle price when the transaction lands, so the entry can differ a little from the one shown. Fees: 0.06% of size to open and again to close, plus hourly borrow. A target or stop becomes a Jupiter order. You can lose the whole margin."}
      </p>

      {blocked && <div className="note warn">{blocked}</div>}
      <button type="button" className={`btn open ${action.tone}`} disabled={action.disabled} onClick={action.run}>{action.label}</button>
      {(msg || sig) && (
        <div className={`note ${stage === "error" ? "warn" : ""}`} role="status">
          {msg}{sig && <> <a href={`https://solscan.io/tx/${sig}`} target="_blank" rel="noreferrer">View transaction</a></>}
        </div>
      )}

      <PerpsPositions wallet={wallet} auth={getAccessToken} perps={perps} prices={prices} />
      <YoloPositions wallet={wallet} auth={getAccessToken} yolo={yolo} prices={prices} />
    </div>
  );
}
