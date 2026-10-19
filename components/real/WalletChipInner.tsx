"use client";
import { usePrivy } from "@privy-io/react-auth";
import { useWallets } from "@privy-io/react-auth/solana";

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export default function WalletChipInner() {
  const { ready, authenticated, login, logout, user } = usePrivy();
  const { wallets } = useWallets();
  if (!ready) return null;
  if (!authenticated) return <button type="button" className="btn ghost sm" onClick={() => login()}>Sign in with X</button>;
  const handle = user?.twitter?.username;
  const addr = wallets[0]?.address;
  return (
    <button type="button" className="live" title={addr ? `${addr}. Click to sign out.` : "Sign out"} onClick={() => logout()}>
      <span className="dot" />{handle ? `@${handle}` : "signed in"}{addr ? <b>{short(addr)}</b> : null}
    </button>
  );
}
