// MagicBlock's price oracle: Pyth Lazer prices, pushed every ~50ms into accounts on MagicBlock's
// Solana rollup. Free to read, no key. Pure helpers here; the live connection is in ./oracle.ts.
//
// Account layout, the same as a Pyth receiver price update: price i64 LE at byte 73, decimal places i32 LE
// at 89, publish time i64 LE (unix seconds) at 93. Accounts were 134 bytes until 17 Dec 2026 and are 144
// since, with the publish time in milliseconds at byte 133. MagicBlock has resized them once, so nothing
// here depends on the exact size: an account is recognised by its address, its first 8 bytes and its layout.
import { FEEDS, type MbFeed } from "./mb-feeds.ts";

export const PROGRAM = "PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd";
export const MIN_ACCOUNT_SIZE = 134;
/** The first 8 bytes of every price feed account. */
export const FEED_TAG = Buffer.from([234, 161, 14, 36, 172, 239, 15, 232]);
const FULLY_VERIFIED = 1; // any other level is a byte longer, which would shift every field after it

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

/** Price and publish time (ms) from an account's bytes. Null when the bytes aren't a price account.
 *  expo is the feed list's exponent, used only if the account's own decimal places can't be read. */
export function decodeAccount(data: Buffer, expo: number): { price: number; pub: number } | null {
  if (data.length < MIN_ACCOUNT_SIZE || !data.subarray(0, 8).equals(FEED_TAG) || data[40] !== FULLY_VERIFIED) return null;
  const raw = data.readBigInt64LE(73);
  if (raw <= 0n) return null;
  // The program writes the decimal places Pyth signed, so the account is the truth and the list the fallback.
  const own = data.readInt32LE(89);
  const places = own >= 0 && own <= 18 ? own : -expo;
  const ms = data.length >= 141 ? Number(data.readBigInt64LE(133)) : 0;
  const pub = ms > 0 ? ms : Number(data.readBigInt64LE(93)) * 1000;
  // Divide by a power of ten (exact for these sizes) rather than multiply by 10^-places, which adds float noise.
  return { price: Number(raw) / 10 ** places, pub };
}
