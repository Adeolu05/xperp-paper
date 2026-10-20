"use client";
import { usePrivy } from "@privy-io/react-auth";
import { shortAddr, useLinkedWallets } from "./wallets";

export default function WalletChipInner() {
  const { ready, authenticated, login, logout, user } = usePrivy();
  const { usable } = useLinkedWallets();
  if (!ready) return null;
  if (!authenticated) return <button type="button" className="btn ghost sm" onClick={() => login()}>Sign in</button>;
  const handle = user?.twitter?.username;
  const addr = usable[0]?.wallet.address;
  return (
    <button type="button" className="live" title={addr ? `${addr}. Click to sign out.` : "Sign out"} onClick={() => logout()}>
      <span className="dot" />{handle ? `@${handle}` : "signed in"}{addr ? <b>{shortAddr(addr)}</b> : null}
    </button>
  );
}
