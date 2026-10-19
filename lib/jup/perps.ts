// Jupiter Perpetuals: build the transaction that opens a real position mirroring a paper call.
// No hosted trade API exists; you create a PositionRequest account on-chain and Jupiter's keepers
// execute it. The instruction is encoded by hand from the program IDL (lib/jup/idl.ts, kept for reference)
// and checked against the official examples:
// https://github.com/julianfssen/jupiter-perps-anchor-idl-parsing
// Safe to import on the client (no server-only code). The user signs; this file never holds keys.
import { ComputeBudgetProgram, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createCloseAccountInstruction, createSyncNativeInstruction, getAssociatedTokenAddressSync, NATIVE_MINT } from "@solana/spl-token";
import { sha256 } from "@noble/hashes/sha256";

export const PERPS_PROGRAM_ID = new PublicKey("PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu");
export const EVENT_AUTHORITY = new PublicKey("37hJBDnntwqhGbK7L6M1bLyvccj4u55CCUiLPdYkiqBN");
export const JLP_POOL = new PublicKey("5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq");
export const PERPETUALS_PDA = PublicKey.findProgramAddressSync([Buffer.from("perpetuals")], PERPS_PROGRAM_ID)[0];
const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

export interface JupMarket { coin: "SOL" | "ETH" | "BTC"; custody: PublicKey; mint: PublicKey; decimals: number; maxLeverage: number }
/** The three markets the JLP pool trades. "Everything Jupiter offers" is this list. */
export const JUP_MARKETS: Record<string, JupMarket> = {
  SOL: { coin: "SOL", custody: new PublicKey("7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz"), mint: NATIVE_MINT, decimals: 9, maxLeverage: 100 },
  ETH: { coin: "ETH", custody: new PublicKey("AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn"), mint: new PublicKey("7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs"), decimals: 8, maxLeverage: 100 },
  BTC: { coin: "BTC", custody: new PublicKey("5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm"), mint: new PublicKey("3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh"), decimals: 8, maxLeverage: 100 },
};
export const STABLES = {
  USDC: { custody: new PublicKey("G18jKKXQwBbrHeiK3C9MRXhkHsLHf7XgCSisykV46EZa"), mint: new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"), decimals: 6 },
  USDT: { custody: new PublicKey("4vkNeXiYEUizLdrpdPS1eC2mccyM4NUPRtERrk6ZETkk"), mint: new PublicKey("Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"), decimals: 6 },
};
/** Market names as the paper side knows them -> Jupiter market. */
export const jupMarketFor = (coin: string): JupMarket | null => JUP_MARKETS[coin.toUpperCase()] ?? null;
export { canTailOnJupiter } from "./markets.ts";

const USD = 1_000_000; // Jupiter's USD values are scaled to 6 decimals

export function positionPda(owner: PublicKey, custody: PublicKey, collateralCustody: PublicKey, side: 1 | -1): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("position"), owner.toBuffer(), JLP_POOL.toBuffer(), custody.toBuffer(), collateralCustody.toBuffer(), Buffer.from([side === 1 ? 1 : 2])],
    PERPS_PROGRAM_ID,
  )[0];
}

const u64 = (n: bigint): Buffer => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b; };

export function positionRequestPda(position: PublicKey, counter: bigint, change: "increase" | "decrease"): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("position_request"), position.toBuffer(), u64(counter), Buffer.from([change === "increase" ? 1 : 2])],
    PERPS_PROGRAM_ID,
  )[0];
}

// Anchor instruction layout: 8-byte discriminator = sha256("global:<snake_case name>")[0..8], then Borsh-encoded args.
// CreateIncreasePositionMarketRequestParams (from the IDL, in order):
//   sizeUsdDelta u64, collateralTokenDelta u64, side enum(None=0, Long=1, Short=2) u8,
//   priceSlippage u64, jupiterMinimumOut Option<u64> (u8 tag + u64), counter u64
const IX_NAME = "create_increase_position_market_request";
const DISC = Buffer.from(sha256(new TextEncoder().encode(`global:${IX_NAME}`)).slice(0, 8));

export interface IncreaseParams { sizeUsdDelta: bigint; collateralTokenDelta: bigint; side: 1 | -1; priceSlippage: bigint; jupiterMinimumOut: bigint | null; counter: bigint }

export function encodeIncrease(p: IncreaseParams): Buffer {
  return Buffer.concat([
    DISC, u64(p.sizeUsdDelta), u64(p.collateralTokenDelta), Buffer.from([p.side === 1 ? 1 : 2]), u64(p.priceSlippage),
    p.jupiterMinimumOut == null ? Buffer.from([0]) : Buffer.concat([Buffer.from([1]), u64(p.jupiterMinimumOut)]),
    u64(p.counter),
  ]);
}

/** Decode the instruction's data back (used server-side to read the size out of a confirmed transaction). */
export function decodeIncrease(data: Buffer): IncreaseParams | null {
  if (data.length < 8 || !data.subarray(0, 8).equals(DISC)) return null;
  let o = 8;
  const rd = () => { const v = data.readBigUInt64LE(o); o += 8; return v; };
  const sizeUsdDelta = rd(), collateralTokenDelta = rd();
  const sideByte = data[o++]; const side: 1 | -1 = sideByte === 2 ? -1 : 1;
  const priceSlippage = rd();
  const tag = data[o++]; const jupiterMinimumOut = tag ? rd() : null;
  const counter = rd();
  return { sizeUsdDelta, collateralTokenDelta, side, priceSlippage, jupiterMinimumOut, counter };
}

export interface OpenParams {
  owner: PublicKey;
  coin: string;             // BTC | ETH | SOL
  side: 1 | -1;
  sizeUsd: number;          // notional in USD
  collateralUsd: number;    // margin in USD
  /** Oracle-ish price of the market right now, used for slippage and to size collateral. */
  price: number;
  /** Price of the input token in USD (1 for USDC, the market price for SOL collateral). */
  inputPrice: number;
  /** What the user pays with. Longs: the market's own token (no swap) or USDC (swap, needs minOut). Shorts: USDC. */
  inputMint: "SOL" | "ETH" | "BTC" | "USDC";
  /** Required when the input must be swapped (e.g. USDC into a long). From Jupiter's quote API, in the collateral token's atomic units. */
  jupiterMinimumOut?: bigint | null;
  slippageBps?: number;     // default 100 = 1%
  priorityMicroLamports?: number;
}

export interface BuiltOpen {
  instructions: TransactionInstruction[];
  position: PublicKey;
  positionRequest: PublicKey;
  counter: string;
  collateralTokenDelta: bigint;
  sizeUsdDelta: bigint;
}

/** Instructions for a market open. Caller adds a blockhash, compiles, and has the user sign. */
export function buildOpenPosition(p: OpenParams): BuiltOpen {
  const m = jupMarketFor(p.coin);
  if (!m) throw new Error(`${p.coin} isn't a Jupiter perps market`);
  if (!(p.sizeUsd > 0) || !(p.collateralUsd > 0) || !(p.price > 0) || !(p.inputPrice > 0)) throw new Error("size, collateral and prices must be positive");
  const lev = p.sizeUsd / p.collateralUsd;
  if (lev > m.maxLeverage + 1e-9) throw new Error(`Jupiter caps ${m.coin} at ${m.maxLeverage}x`);

  // Longs are collateralised in the market's own token; shorts in a stable.
  const collateralCustody = p.side === 1 ? m.custody : STABLES.USDC.custody;
  const input = p.inputMint === "USDC" ? { mint: STABLES.USDC.mint, decimals: STABLES.USDC.decimals } : { mint: JUP_MARKETS[p.inputMint].mint, decimals: JUP_MARKETS[p.inputMint].decimals };
  const collateralMint = p.side === 1 ? m.mint : STABLES.USDC.mint;
  const needsSwap = !input.mint.equals(collateralMint);
  if (needsSwap && (p.jupiterMinimumOut == null || p.jupiterMinimumOut <= 0n)) throw new Error("This input needs a swap: pass jupiterMinimumOut from Jupiter's quote");

  const position = positionPda(p.owner, m.custody, collateralCustody, p.side);
  const counter = BigInt(Math.floor(Math.random() * 1_000_000_000));
  const positionRequest = positionRequestPda(position, counter, "increase");
  const positionRequestAta = getAssociatedTokenAddressSync(input.mint, positionRequest, true);
  const fundingAccount = getAssociatedTokenAddressSync(input.mint, p.owner);

  const collateralTokenDelta = BigInt(Math.floor((p.collateralUsd / p.inputPrice) * 10 ** input.decimals));
  const sizeUsdDelta = BigInt(Math.round(p.sizeUsd * USD));
  const slip = (p.slippageBps ?? 100) / 10_000;
  // Worst acceptable price: above market for longs, below for shorts.
  const priceSlippage = BigInt(Math.round(p.price * (p.side === 1 ? 1 + slip : 1 - slip) * USD));

  const pre: TransactionInstruction[] = [];
  const post: TransactionInstruction[] = [];
  if (input.mint.equals(NATIVE_MINT)) {
    // Wrap exactly the collateral amount of SOL, and unwrap whatever is left afterwards.
    pre.push(createAssociatedTokenAccountIdempotentInstruction(p.owner, fundingAccount, p.owner, NATIVE_MINT));
    pre.push(SystemProgram.transfer({ fromPubkey: p.owner, toPubkey: fundingAccount, lamports: collateralTokenDelta }));
    pre.push(createSyncNativeInstruction(fundingAccount));
    post.push(createCloseAccountInstruction(fundingAccount, p.owner, p.owner));
  }

  const keys = [
    { pubkey: p.owner, isSigner: true, isWritable: true },
    { pubkey: fundingAccount, isSigner: false, isWritable: true },
    { pubkey: PERPETUALS_PDA, isSigner: false, isWritable: false },
    { pubkey: JLP_POOL, isSigner: false, isWritable: false },
    { pubkey: position, isSigner: false, isWritable: true },
    { pubkey: positionRequest, isSigner: false, isWritable: true },
    { pubkey: positionRequestAta, isSigner: false, isWritable: true },
    { pubkey: m.custody, isSigner: false, isWritable: false },
    { pubkey: collateralCustody, isSigner: false, isWritable: false },
    { pubkey: input.mint, isSigner: false, isWritable: false },
    { pubkey: PERPS_PROGRAM_ID, isSigner: false, isWritable: false }, // referral: optional, "none" is encoded as the program id
    { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: ASSOCIATED_TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    { pubkey: EVENT_AUTHORITY, isSigner: false, isWritable: false },
    { pubkey: PERPS_PROGRAM_ID, isSigner: false, isWritable: false },
  ];
  const ix = new TransactionInstruction({ programId: PERPS_PROGRAM_ID, keys, data: encodeIncrease({ sizeUsdDelta, collateralTokenDelta, side: p.side, priceSlippage, jupiterMinimumOut: needsSwap ? p.jupiterMinimumOut! : null, counter }) });

  const instructions = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: p.priorityMicroLamports ?? 50_000 }),
    ...pre, ix, ...post,
  ];
  return { instructions, position, positionRequest, counter: counter.toString(), collateralTokenDelta, sizeUsdDelta };
}

/** Compile to a v0 transaction ready for the wallet. */
export function compile(owner: PublicKey, instructions: TransactionInstruction[], recentBlockhash: string): VersionedTransaction {
  return new VersionedTransaction(new TransactionMessage({ payerKey: owner, recentBlockhash, instructions }).compileToV0Message());
}
