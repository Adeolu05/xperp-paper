"use client";
// "Tail for real": open a Jupiter Perps or Jupiter YOLO position that mirrors (or fades) this paper call,
// signed by the user's own wallet: the Privy wallet made at X sign-in, or a linked extension (Phantom, Solflare,
// Backpack). Alpha: no xPerp fee instruction yet. Every number is shown before signing, and the real fill is
// reported back to the ledger afterwards. YOLO lives in YoloTail.tsx.
import { useEffect, useMemo, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { useSignAndSendTransaction } from "@privy-io/react-auth/solana";
import { Connection, PublicKey } from "@solana/web3.js";
import { encode as b58encode } from "@/lib/b58";
import { buildOpenPosition, compile, jupMarketFor, STABLES } from "@/lib/jup/perps";
import { SOLANA_RPC } from "@/lib/realflags";
import { useLivePrices } from "@/lib/live";
import { fmtPrice, liqPrice, YOLO_MIN } from "@/lib/position";
import { JUP_COINS } from "@/lib/jup/markets";
import { useYolo, YoloOpen, YoloPositions } from "./YoloTail";
import { shortAddr, useLinkedWallets } from "./wallets";

interface Props { callId: string; coin: string; side: 1 | -1; leverage: number }
type Pay = "SOL" | "USDC";
type Stage = "idle" | "quote" | "sign" | "record" | "done" | "error";
type Venue = "perps" | "yolo";
const MIN_SOL = 0.005; // kept in the wallet for fees and the request account's rent

export default function TailRealInner({ callId, coin, side: callSide, leverage: callLev }: Props) {
  const market = jupMarketFor(coin);
  const { ready, authenticated, login, linkWallet, connectWallet, getAccessToken } = usePrivy();
  const { usable, offline } = useLinkedWallets();
  const [picked, setPicked] = useState<string | null>(null);
  const { signAndSendTransaction } = useSignAndSendTransaction();
  const { prices } = useLivePrices([...JUP_COINS]);
  const price = prices[coin] ?? null;
  const solPrice = prices.SOL ?? null;

  const [venue, setVenue] = useState<Venue>(callLev >= YOLO_MIN ? "yolo" : "perps");
  const [fade, setFade] = useState(false);
  const [marginUsd, setMarginUsd] = useState(20);
  const [lev, setLev] = useState(Math.min(callLev, market?.maxLeverage ?? 100));
  const [pay, setPay] = useState<Pay>("USDC");
  const [stage, setStage] = useState<Stage>("idle");
  const [msg, setMsg] = useState<string>("");
  const [sig, setSig] = useState<string>("");
  const side: 1 | -1 = fade ? (callSide === 1 ? -1 : 1) : callSide;
  const sizeUsd = Math.round(marginUsd * lev * 100) / 100;

  // Longs on SOL can be paid in SOL with no swap; everything else is simplest from USDC.
  useEffect(() => { if (side === 1 && coin === "SOL") setPay("SOL"); else setPay("USDC"); }, [side, coin]);

  const preview = useMemo(() => {
    if (!price) return null;
    return { liq: liqPrice({ s: side, e: price, l: lev }), entry: price };
  }, [price, side, lev]);

  const wallet = (usable.find((u) => u.wallet.address === picked) ?? usable[0])?.wallet;
  const hasExtension = usable.some((u) => !u.embedded) || offline.length > 0;
  const yolo = useYolo(authenticated ? wallet?.address : undefined, getAccessToken);
  if (!market) return null;

  async function go() {
    if (!wallet || !price || !preview || !market) return;
    try {
      setMsg(""); setSig("");
      const bal = yolo.state?.balances;
      if (bal) {
        if (bal.sol < MIN_SOL) throw new Error(`Add some SOL for network fees first: keep at least ${MIN_SOL} SOL in the wallet.`);
        if (pay === "USDC" && bal.usdc < marginUsd) throw new Error(`Not enough USDC: $${marginUsd} margin, ${bal.usdc.toFixed(2)} USDC in the wallet. Add funds from the wallet menu at the top.`);
        if (pay === "SOL" && solPrice && (bal.sol - MIN_SOL) * solPrice < marginUsd) throw new Error(`Not enough SOL: $${marginUsd} margin plus ${MIN_SOL} SOL for fees, ${bal.sol.toFixed(4)} SOL in the wallet.`);
      }
      const owner = new PublicKey(wallet.address);
      const needsSwap = !(side === 1 && pay === coin) && !(side === -1 && pay === "USDC");
      let minOut: bigint | null = null;
      if (needsSwap) {
        setStage("quote");
        const inMint = pay === "USDC" ? STABLES.USDC.mint : market.mint;
        const outMint = side === 1 ? market.mint : STABLES.USDC.mint;
        const inDec = pay === "USDC" ? 6 : market.decimals;
        const inPrice = pay === "USDC" ? 1 : (solPrice ?? price);
        const amount = Math.floor((marginUsd / inPrice) * 10 ** inDec);
        const q = await fetch(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${inMint.toBase58()}&outputMint=${outMint.toBase58()}&amount=${amount}&slippageBps=100`).then((r) => r.json());
        if (!q?.otherAmountThreshold) throw new Error("Couldn't get a swap quote from Jupiter.");
        minOut = BigInt(q.otherAmountThreshold);
      }
      const built = buildOpenPosition({
        owner, coin, side, sizeUsd, collateralUsd: marginUsd, price,
        inputPrice: pay === "USDC" ? 1 : (solPrice ?? price),
        inputMint: pay === "SOL" ? "SOL" : "USDC",
        jupiterMinimumOut: minOut,
      });
      setStage("sign");
      const conn = new Connection(SOLANA_RPC, "confirmed");
      const { blockhash } = await conn.getLatestBlockhash("confirmed");
      const tx = compile(owner, built.instructions, blockhash);
      const out = await signAndSendTransaction({ transaction: tx.serialize(), wallet, chain: "solana:mainnet" });
      const signature = b58encode(out.signature);
      setSig(signature);
      setStage("record");
      const token = await getAccessToken();
      const r = await fetch("/api/real/tail", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ callId, sig: signature }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Couldn't record the fill.");
      setStage("done");
      setMsg(`Request sent. Jupiter's keeper fills it in a few seconds. Size $${j.sizeUsd}.`);
    } catch (e) {
      setStage("error");
      setMsg(e instanceof Error ? e.message : "Something went wrong.");
    }
  }

  const busy = stage === "quote" || stage === "sign" || stage === "record";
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
            <button type="button" className={venue === "perps" ? "on" : ""} onClick={() => setVenue("perps")}>Perps, up to {market.maxLeverage}x</button>
            <button type="button" className={venue === "yolo" ? "on" : ""} onClick={() => setVenue("yolo")}>YOLO, 500x to 1,000x</button>
          </div>
          {venue === "yolo" ? (
            <YoloOpen callId={callId} coin={coin} side={side} callLev={callLev} sideControl={sideControl} wallet={wallet} auth={getAccessToken} yolo={yolo} price={price} solPrice={solPrice} />
          ) : (
            <>
              <div className="rt-grid">
                {sideControl}
                <label>Margin, USD
                  <input type="number" min={5} step={5} value={marginUsd} onChange={(e) => setMarginUsd(Math.max(1, Number(e.target.value) || 0))} />
                </label>
                <label>Leverage
                  <input type="number" min={1} max={market.maxLeverage} step={1} value={lev} onChange={(e) => setLev(Math.min(market.maxLeverage, Math.max(1, Number(e.target.value) || 1)))} />
                </label>
                <label>Pay with
                  <div className="seg">
                    {(side === 1 && coin === "SOL") && <button type="button" className={pay === "SOL" ? "on" : ""} onClick={() => setPay("SOL")}>SOL</button>}
                    <button type="button" className={pay === "USDC" ? "on" : ""} onClick={() => setPay("USDC")}>USDC</button>
                  </div>
                </label>
              </div>
              <dl className="summary">
                <div><dt>Size</dt><dd className="num">${sizeUsd.toLocaleString()}</dd></div>
                <div><dt>Entry (approx.)</dt><dd className="num">{preview ? fmtPrice(preview.entry) : "…"}</dd></div>
                <div><dt>Liquidation (approx.)</dt><dd className="num down">{preview ? fmtPrice(preview.liq) : "…"}</dd></div>
                <div><dt>Wallet</dt><dd className="num">{wallet.address.slice(0, 4)}…{wallet.address.slice(-4)}</dd></div>
              </dl>
              <p className="fine">Jupiter fills at its own oracle price, so the real entry will differ slightly from this card's. Jupiter's open fee and borrow rate apply. This is real money and leveraged; you can lose the whole margin.</p>
              <div className="rt-row">
                <button type="button" className={`btn ${side === 1 ? "side-long" : "side-short"}`} disabled={busy || !price} onClick={go}>
                  {stage === "quote" ? "Getting quote…" : stage === "sign" ? "Sign in your wallet…" : stage === "record" ? "Recording…" : `Open ${side === 1 ? "long" : "short"} ${coin} ${lev}x for $${sizeUsd}`}
                </button>
                {sig && <a className="muted" href={`https://solscan.io/tx/${sig}`} target="_blank" rel="noreferrer">View transaction</a>}
              </div>
              {msg && <div className={`note ${stage === "error" ? "warn" : ""}`}>{msg}</div>}
            </>
          )}
          <YoloPositions wallet={wallet} auth={getAccessToken} yolo={yolo} prices={prices} />
        </>
      )}
    </section>
  );
}
