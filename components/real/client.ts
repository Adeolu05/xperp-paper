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

/** A wire transaction's signature slots (offset of the first one, how many) and the message bytes they sign. */
function slots(tx: Uint8Array): { at: number; n: number; message: Uint8Array } {
  let n = 0, shift = 0, at = 0;
  for (;;) {
    const b = tx[at++];
    n |= (b & 0x7f) << shift;
    if (!(b & 0x80)) break;
    shift += 7;
  }
  return { at, n, message: tx.subarray(at + 64 * n) };
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

// Jupiter's Perps transactions arrive with one of Jupiter's signatures already on them, and Phantom blocks a
// transaction that another key signed before the wallet ("This dApp could be malicious"). Phantom's guidance is
// to have the wallet sign first, so the wallet gets the transaction with those signatures blanked and they go
// back on after it signs. They stay valid because they sign the same message bytes.
export function useSigner(wallet: ConnectedStandardSolanaWallet | undefined): Sign {
  const { signTransaction } = useSignTransaction();
  return async (b64) => {
    if (!wallet) throw new Error("Connect a wallet first.");
    const built = fromB64(b64);
    const { at, n, message } = slots(built);
    const blank = built.slice();
    blank.fill(0, at, at + 64 * n);
    const signed = (await signTransaction({ transaction: blank, wallet, chain: "solana:mainnet" })).signedTransaction;
    const out = slots(signed);
    const presigned = Array.from({ length: n }, (_, k) => k).filter((k) => built.subarray(at + 64 * k, at + 64 * (k + 1)).some((x) => x !== 0));
    if (presigned.length === 0) return toB64(signed);
    if (out.n !== n || !same(out.message, message)) throw new Error("Your wallet changed the transaction, so Jupiter can't add its signature. Nothing was sent.");
    const done = signed.slice();
    for (const k of presigned) done.set(built.subarray(at + 64 * k, at + 64 * (k + 1)), out.at + 64 * k);
    return toB64(done);
  };
}
