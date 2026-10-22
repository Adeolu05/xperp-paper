"use client";
// "Tail for real": open a Jupiter Perps or Jupiter YOLO position that mirrors (or fades) this paper call,
// signed by the user's own wallet: the Privy wallet made at X sign-in, or a linked extension (Phantom, Solflare,
// Backpack). Alpha: no xPerp fee instruction yet. Every number is shown before signing, and the server records the
// real fill against this call once it lands. Perps lives in PerpsTail.tsx, YOLO in YoloTail.tsx.
import { useMemo, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import type { PerpsPay } from "@/lib/jup/perpsApi";
import { useLivePrices } from "@/lib/live";
import { fmtPrice, liqPrice, YOLO_MIN } from "@/lib/position";
import { JUP_COINS } from "@/lib/jup/markets";
import { errText, useSigner } from "./client";
import { openPerps, PERPS_MIN_MARGIN, PERPS_OPEN_FEE, PerpsPositions, perpsPay, usePerps, type PerpsStage } from "./PerpsTail";
import { useYolo, YoloOpen, YoloPositions } from "./YoloTail";
import { shortAddr, useLinkedWallets } from "./wallets";

interface Props { callId: string; coin: string; side: 1 | -1; leverage: number }
type Venue = "perps" | "yolo";
const PERPS_MAX = 250; // Jupiter Perps: more than 1.1x, up to 250x
const STAGE_LABEL: Partial<Record<PerpsStage, string>> = { build: "Getting Jupiter's quote…", sign: "Sign in your wallet…", send: "Sending to Jupiter…" };

export default function TailRealInner({ callId, coin, side: callSide, leverage: callLev }: Props) {
  const { ready, authenticated, login, linkWallet, connectWallet, getAccessToken } = usePrivy();
  const { usable, offline } = useLinkedWallets();
  const [picked, setPicked] = useState<string | null>(null);
  const { prices } = useLivePrices([...JUP_COINS]);
  const price = prices[coin] ?? null;
  const solPrice = prices.SOL ?? null;

  const [venue, setVenue] = useState<Venue>(callLev >= YOLO_MIN ? "yolo" : "perps");
  const [fade, setFade] = useState(false);
  const [marginUsd, setMarginUsd] = useState(20);
  const [lev, setLev] = useState(Math.max(2, Math.min(callLev, PERPS_MAX)));
  const [payPick, setPay] = useState<PerpsPay | null>(null);
  const [stage, setStage] = useState<PerpsStage>("idle");
  const [msg, setMsg] = useState<string>("");
  const [sig, setSig] = useState<string>("");
  const side: 1 | -1 = fade ? (callSide === 1 ? -1 : 1) : callSide;
  const sizeUsd = Math.round(marginUsd * lev * 100) / 100;

  const preview = useMemo(() => {
    if (!price) return null;
    return { liq: liqPrice({ s: side, e: price, l: lev }), entry: price };
  }, [price, side, lev]);

  const wallet = (usable.find((u) => u.wallet.address === picked) ?? usable[0])?.wallet;
  const hasExtension = usable.some((u) => !u.embedded) || offline.length > 0;
  const yolo = useYolo(authenticated ? wallet?.address : undefined, getAccessToken);
  const perps = usePerps(authenticated ? wallet?.address : undefined, getAccessToken);
  const sign = useSigner(wallet);
  const bal = perps.state?.balances ?? yolo.state?.balances ?? null;
  const pay = payPick ?? perpsPay(bal, marginUsd);
  if (!(JUP_COINS as readonly string[]).includes(coin)) return null;

  async function go() {
    if (!wallet || !price || !bal) return;
    setMsg(""); setSig("");
    try {
      const r = await openPerps({
        auth: getAccessToken, sign, wallet: wallet.address, bal, coin, side, leverage: lev, margin: marginUsd,
        pay, solPrice, tp: null, sl: null, callId, onStage: setStage,
      });
      setSig(r.txid);
      if (r.status === "failed") throw new Error("The open failed on-chain. Nothing was opened.");
      setStage("done");
      setMsg(r.status === "confirmed" ? `Open on Jupiter. Size $${r.sizeUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}.` : "Sent. Solana hasn't confirmed it yet; the position shows below once it lands.");
    } catch (e) {
      setStage("error");
      setMsg(errText(e));
    } finally {
      perps.refresh();
    }
  }

  const busy = stage === "build" || stage === "sign" || stage === "send";
  const sideControl = (
    <label>Side
      <div className="seg">
        <button type="button" className={!fade ? `on ${callSide === 1 ? "long" : "short"}` : ""} onClick={() => setFade(false)}>Tail {callSide === 1 ? "long" : "short"}</button>
        <button type="button" className={fade ? `on ${callSide === 1 ? "short" : "long"}` : ""} onClick={() => setFade(true)}>Fade {callSide === 1 ? "short" : "long"}</button>
      </div>
    </label>
  );
  return (
    <section className="panel realtail" aria-labelledby="realtail">
      <div className="rt-head">
        <h2 id="realtail" className="tabh">Tail for real <span className="src web">alpha</span></h2>
        <span className="muted">Jupiter, your wallet, you sign. No xPerp fee during the alpha.</span>
      </div>

      {!ready ? null : !authenticated ? (
        <div className="rt-row">
          <button type="button" className="btn" onClick={() => login({ loginMethods: ["twitter"] })}>Sign in with X</button>
          <button type="button" className="btn ghost" onClick={() => login({ loginMethods: ["wallet"], walletChainType: "solana-only" })}>Connect wallet</button>
          <span className="muted">X sign-in makes you a new Solana wallet to fund. Connect wallet trades from your Phantom, Solflare or Backpack.</span>
        </div>
      ) : !wallet ? (
        offline.length ? (
          <div className="rt-row">
            <button type="button" className="btn" onClick={() => connectWallet({ walletChainType: "solana-only" })}>Connect {shortAddr(offline[0])}</button>
            <span className="muted">Your wallet isn&apos;t connected in this browser. Unlock it and connect.</span>
          </div>
        ) : <p className="muted">Setting up your wallet…</p>
      ) : (
        <>
          <div className="rt-row">
            {usable.length > 1 ? (
              <div className="seg wallets" aria-label="Pay from">
                {usable.map((u) => (
                  <button key={u.wallet.address} type="button" className={u.wallet.address === wallet.address ? "on" : ""} onClick={() => setPicked(u.wallet.address)}>
                    {u.label}<span className="rt-addr">{shortAddr(u.wallet.address)}</span>
                  </button>
                ))}
              </div>
            ) : <span className="muted">Paying from {usable[0].label} {shortAddr(wallet.address)}</span>}
            {!hasExtension && <button type="button" className="btn ghost sm" onClick={() => linkWallet({ walletChainType: "solana-only" })}>Link Phantom, Solflare or Backpack</button>}
          </div>
          <div className="seg venue">
            <button type="button" className={venue === "perps" ? "on" : ""} onClick={() => setVenue("perps")}>Perps, up to {PERPS_MAX}x</button>
            <button type="button" className={venue === "yolo" ? "on" : ""} onClick={() => setVenue("yolo")}>YOLO, 500x to 1,000x</button>
          </div>
          {venue === "yolo" ? (
            <YoloOpen callId={callId} coin={coin} side={side} callLev={callLev} sideControl={sideControl} wallet={wallet} auth={getAccessToken} yolo={yolo} price={price} solPrice={solPrice} />
          ) : (
            <>
              <div className="rt-grid">
                {sideControl}
                <label>Margin, USD
                  <input type="number" min={PERPS_MIN_MARGIN} step={5} value={marginUsd} onChange={(e) => setMarginUsd(Math.max(1, Number(e.target.value) || 0))} />
                </label>
                <label>Leverage
                  <input type="number" min={2} max={PERPS_MAX} step={1} value={lev} onChange={(e) => setLev(Math.min(PERPS_MAX, Math.max(2, Number(e.target.value) || 2)))} />
                </label>
                <label>Pay with
                  <div className="seg">
                    {(["USDC", "SOL"] as const).map((x) => <button key={x} type="button" className={pay === x ? "on" : ""} onClick={() => setPay(x)}>{x}</button>)}
                  </div>
                </label>
              </div>
              <dl className="summary">
                <div><dt>Size</dt><dd className="num">${sizeUsd.toLocaleString()}</dd></div>
                <div><dt>Entry (approx.)</dt><dd className="num">{preview ? fmtPrice(preview.entry) : "…"}</dd></div>
                <div><dt>Liquidation (approx.)</dt><dd className="num down">{preview ? fmtPrice(preview.liq) : "…"}</dd></div>
                <div><dt>Wallet</dt><dd className="num">{shortAddr(wallet.address)}{bal ? `, ${bal.usdc.toFixed(2)} USDC, ${bal.sol.toFixed(4)} SOL` : ""}</dd></div>
              </dl>
              <p className="fine">Jupiter fills at its own oracle price, so the real entry will differ slightly from this card's. Fees: ${(sizeUsd * PERPS_OPEN_FEE).toFixed(2)} to open (0.06% of size), the same to close, plus hourly borrow. Smallest margin ${PERPS_MIN_MARGIN}. The wallet also needs about 0.02 SOL for network fees. This is real money and leveraged; you can lose the whole margin.</p>
              <div className="rt-row">
                <button type="button" className={`btn ${side === 1 ? "side-long" : "side-short"}`} disabled={busy || !price} onClick={go}>
                  {STAGE_LABEL[stage] ?? `Open ${side === 1 ? "long" : "short"} ${coin} ${lev}x for $${sizeUsd}`}
                </button>
                {sig && <a className="muted" href={`https://solscan.io/tx/${sig}`} target="_blank" rel="noreferrer">View transaction</a>}
              </div>
              {msg && <div className={`note ${stage === "error" ? "warn" : ""}`}>{msg}</div>}
            </>
          )}
          <PerpsPositions wallet={wallet} auth={getAccessToken} perps={perps} prices={prices} />
          <YoloPositions wallet={wallet} auth={getAccessToken} yolo={yolo} prices={prices} />
        </>
      )}
    </section>
  );
}
