"use client";
// Browser helpers shared by the real-money trade forms: authed calls to our /api/real routes, and signing a
// base64 transaction with the user's Solana wallet (Privy's embedded wallet or a linked extension).
import { useSignTransaction, type ConnectedStandardSolanaWallet } from "@privy-io/react-auth/solana";

export type Auth = () => Promise<string | null>;
export type Sign = (txBase64: string) => Promise<string>;

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toB64 = (b: Uint8Array) => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
export const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

export async function api<T>(auth: Auth, path: string, body?: unknown): Promise<T> {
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

export function useSigner(wallet: ConnectedStandardSolanaWallet | undefined): Sign {
  const { signTransaction } = useSignTransaction();
  return async (b64) => {
    if (!wallet) throw new Error("Connect a wallet first.");
    return toB64((await signTransaction({ transaction: fromB64(b64), wallet, chain: "solana:mainnet" })).signedTransaction);
  };
}
