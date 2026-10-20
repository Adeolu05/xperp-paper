"use client";
// The user's Solana wallets that can sign right now. Privy's useWallets lists every wallet connected in this
// browser, linked to the account or not, and the server refuses a wallet that isn't linked, so this keeps the
// linked ones. Each gets a name: "Privy wallet" for the one made at X sign-in, otherwise the extension's own
// name (Phantom, Solflare, Backpack). Extension wallets come first. A linked extension wallet that isn't
// connected in this browser (locked, or another device) is listed in `offline`.
import { usePrivy } from "@privy-io/react-auth";
import { useWallets, type ConnectedStandardSolanaWallet } from "@privy-io/react-auth/solana";

export interface UsableWallet { wallet: ConnectedStandardSolanaWallet; label: string; embedded: boolean }

export const shortAddr = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export function useLinkedWallets(): { usable: UsableWallet[]; offline: string[] } {
  const { user } = usePrivy();
  const { wallets } = useWallets();
  const embeddedByAddr = new Map<string, boolean>();
  for (const a of user?.linkedAccounts ?? []) {
    if (a.type === "wallet" && a.chainType === "solana") embeddedByAddr.set(a.address, a.walletClientType === "privy");
  }
  const usable: UsableWallet[] = [];
  for (const w of wallets) {
    const embedded = embeddedByAddr.get(w.address);
    if (embedded === undefined) continue;
    usable.push({ wallet: w, embedded, label: embedded ? "Privy wallet" : w.standardWallet.name });
  }
  usable.sort((a, b) => Number(a.embedded) - Number(b.embedded));
  const connected = new Set(wallets.map((w) => w.address));
  const offline = [...embeddedByAddr].filter(([addr, embedded]) => !embedded && !connected.has(addr)).map(([addr]) => addr);
  return { usable, offline };
}
