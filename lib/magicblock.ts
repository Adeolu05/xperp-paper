// MagicBlock's price oracle: Pyth Lazer prices, pushed every ~50ms into accounts on MagicBlock's
// Solana rollup. Free to read, no key. Pure helpers here; the live connection is in ./oracle.ts.
//
// Account layout (134 bytes): price i64 LE at byte 73, publish time i64 LE (unix seconds) at byte 93.
// The exponent isn't usable from the account, so it comes from MagicBlock's feed list (./mb-feeds.ts).
import { FEEDS, type MbFeed } from "./mb-feeds.ts";

export const PROGRAM = "PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd";
export const ACCOUNT_SIZE = 134;

// Pegged coins have a feed but nothing to trade.
const SKIP = new Set(["USDC", "USDT", "USDE", "USDS", "DAI", "PYUSD", "FDUSD", "TUSD", "USD1"]);
export const TRADABLE: MbFeed[] = FEEDS.filter((f) => !SKIP.has(f.coin));

const byCoin = new Map(TRADABLE.map((f) => [f.coin, f]));
const byPda = new Map(TRADABLE.map((f) => [f.pda, f]));
export const feedByPda = (pda: string) => byPda.get(pda);

/** Market name -> feed and multiplier. Calls made before the switch may say "kPEPE" (per 1000 units). */
export function feedFor(coin: string): { feed: MbFeed; mult: number } | null {
  const k = /^k[A-Z]/.test(coin);
  const feed = byCoin.get((k ? coin.slice(1) : coin).toUpperCase());
  return feed ? { feed, mult: k ? 1000 : 1 } : null;
}

/** Price in the asked market's units (x1000 for "kPEPE"), without float noise from the multiply. */
export const scaled = (price: number, mult: number) => (mult === 1 ? price : Number((price * mult).toPrecision(12)));

/** Price and publish time (ms) from an account's bytes. Null when the bytes aren't a price account. */
export function decodeAccount(data: Buffer, expo: number): { price: number; pub: number } | null {
  if (data.length < ACCOUNT_SIZE) return null;
  const raw = data.readBigInt64LE(73);
  const pub = Number(data.readBigInt64LE(93)) * 1000;
  if (raw <= 0n) return null;
  // Divide by a power of ten (exact for these sizes) rather than multiply by 10^expo, which adds float noise.
  return { price: Number(raw) / 10 ** -expo, pub };
}
