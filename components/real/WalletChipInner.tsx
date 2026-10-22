"use client";
// The signed-in chip in the nav and its menu: the wallet's full address to deposit to, its balances, Add funds
// (Privy's card and exchange flow, when it is switched on in the Privy dashboard), key export for the wallet
// made at X sign-in (the way to take funds out to Phantom or another wallet), and sign out.
import { useCallback, useEffect, useRef, useState } from "react";
import { useAddFunds, usePrivy } from "@privy-io/react-auth";
import { useExportWallet } from "@privy-io/react-auth/solana";
import { USDC_MINT } from "@/lib/jup/markets";
import { shortAddr, useLinkedWallets } from "./wallets";

const SOLANA_MAINNET = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
interface Balances { sol: number; usdc: number; jupusd: number }

export default function WalletChipInner() {
  const { ready, authenticated, login, logout, user, getAccessToken } = usePrivy();
  const { usable } = useLinkedWallets();
  const { addFunds } = useAddFunds();
  const { exportWallet } = useExportWallet();
  const [open, setOpen] = useState(false);
  const [bal, setBal] = useState<Balances | null>(null);
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const w = usable[0];
  const addr = w?.wallet.address;

  const loadBalances = useCallback(async () => {
    if (!addr) return;
    const token = await getAccessToken();
    const r = await fetch(`/api/real/balance?wallet=${addr}`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
    if (r.ok) setBal(await r.json());
  }, [addr, getAccessToken]);

  useEffect(() => { if (open) { setNote(""); loadBalances().catch(() => {}); } }, [open, loadBalances]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (!ready) return null;
  if (!authenticated) return <button type="button" className="btn ghost sm" onClick={() => login()}>Sign in</button>;
  const handle = user?.twitter?.username;

  async function copy() {
    if (!addr) return;
    await navigator.clipboard.writeText(addr).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  async function fund() {
    if (!addr) return;
    setNote("");
    try {
      await addFunds({ destination: { address: addr, chain: SOLANA_MAINNET, asset: USDC_MINT }, fiat: {}, crypto: {} });
      loadBalances().catch(() => {});
    } catch {
      setNote("Card funding isn't available right now. Send USDC or SOL on Solana to the address above.");
    }
  }

  return (
    <div className="wmenu-wrap" ref={box}>
      <button type="button" className="btn ghost sm wallet" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)}>
        {handle ? `@${handle}` : "Signed in"}{addr ? <b>{shortAddr(addr)}</b> : null}
      </button>
      {open && (
        <div className="wmenu" role="menu">
          {addr ? (
            <>
              <div className="wm-sec">
                <span className="muted">{w.label}. Send USDC or SOL on Solana to this address.</span>
                <code className="wm-addr">{addr}</code>
                <button type="button" className="btn ghost sm" onClick={copy}>{copied ? "Copied" : "Copy address"}</button>
              </div>
              <dl className="wm-bal">
                <div><dt>SOL</dt><dd className="num">{bal ? bal.sol.toFixed(4) : "…"}</dd></div>
                <div><dt>USDC</dt><dd className="num">{bal ? bal.usdc.toFixed(2) : "…"}</dd></div>
                {bal && bal.jupusd > 0 ? <div><dt>JupUSD</dt><dd className="num">{bal.jupusd.toFixed(2)}</dd></div> : null}
              </dl>
              <p className="fine">Keep about 0.01 SOL in the wallet for network fees.</p>
              <div className="wm-row">
                <button type="button" className="btn sm" onClick={fund}>Add funds</button>
                {w.embedded && <button type="button" className="btn ghost sm" onClick={() => exportWallet({ address: addr }).catch(() => {})}>Export key</button>}
              </div>
              {w.embedded && <p className="fine">Export key shows this wallet&apos;s private key so you can import it into Phantom or Solflare and move funds out.</p>}
              {note && <div className="note warn">{note}</div>}
            </>
          ) : <p className="muted">Setting up your wallet…</p>}
          <button type="button" className="btn ghost sm" onClick={() => { setOpen(false); logout(); }}>Sign out</button>
        </div>
      )}
    </div>
  );
}
