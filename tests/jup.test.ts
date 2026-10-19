import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair, PublicKey } from "@solana/web3.js";
import { buildOpenPosition, compile, decodeIncrease, encodeIncrease, PERPS_PROGRAM_ID, positionPda, JUP_MARKETS, STABLES, canTailOnJupiter } from "../lib/jup/perps.ts";

const owner = Keypair.generate().publicKey;

test("only Jupiter's three markets are tailable", () => {
  assert.ok(canTailOnJupiter("btc") && canTailOnJupiter("ETH") && canTailOnJupiter("SOL"));
  assert.ok(!canTailOnJupiter("HYPE") && !canTailOnJupiter("DOGE"));
});

test("position PDA is deterministic and differs by side", () => {
  const a = positionPda(owner, JUP_MARKETS.SOL.custody, JUP_MARKETS.SOL.custody, 1);
  const b = positionPda(owner, JUP_MARKETS.SOL.custody, JUP_MARKETS.SOL.custody, 1);
  const c = positionPda(owner, JUP_MARKETS.SOL.custody, STABLES.USDC.custody, -1);
  assert.equal(a.toBase58(), b.toBase58());
  assert.notEqual(a.toBase58(), c.toBase58());
});

test("SOL long paid in SOL: wraps exactly the collateral, encodes size and side, decodes back", () => {
  const b = buildOpenPosition({ owner, coin: "SOL", side: 1, sizeUsd: 100, collateralUsd: 20, price: 190, inputPrice: 190, inputMint: "SOL" });
  assert.equal(b.sizeUsdDelta, 100_000_000n);
  assert.equal(b.collateralTokenDelta, BigInt(Math.floor((20 / 190) * 1e9)));
  const ix = b.instructions.find((i) => i.programId.equals(PERPS_PROGRAM_ID))!;
  assert.equal(ix.keys.length, 16);
  assert.ok(ix.keys[0].pubkey.equals(owner) && ix.keys[0].isSigner);
  const d = decodeIncrease(ix.data)!;
  assert.equal(d.sizeUsdDelta, 100_000_000n);
  assert.equal(d.side, 1);
  assert.equal(d.jupiterMinimumOut, null);
  assert.equal(ix.data.length, 42);
  // wrap: create ATA, transfer, sync; unwrap after
  assert.equal(b.instructions.length, 7);
  const tx = compile(owner, b.instructions, PublicKey.default.toBase58());
  assert.ok(tx.serialize().length < 1232);
});

test("short paid in USDC needs no swap; long paid in USDC needs a quote", () => {
  const s = buildOpenPosition({ owner, coin: "BTC", side: -1, sizeUsd: 500, collateralUsd: 50, price: 81000, inputPrice: 1, inputMint: "USDC" });
  assert.equal(s.instructions.length, 3); // budget x2 + request, no wrapping
  assert.throws(() => buildOpenPosition({ owner, coin: "ETH", side: 1, sizeUsd: 100, collateralUsd: 10, price: 3900, inputPrice: 1, inputMint: "USDC" }), /quote/);
  const ok = buildOpenPosition({ owner, coin: "ETH", side: 1, sizeUsd: 100, collateralUsd: 10, price: 3900, inputPrice: 1, inputMint: "USDC", jupiterMinimumOut: 250_000n });
  const d = decodeIncrease(ok.instructions.at(-1)!.data)!;
  assert.equal(d.jupiterMinimumOut, 250_000n);
  assert.equal(ok.instructions.at(-1)!.data.length, 50);
});

test("encode/decode round-trips and matches Anchor's discriminator", () => {
  const p = { sizeUsdDelta: 123n, collateralTokenDelta: 456n, side: -1 as const, priceSlippage: 789n, jupiterMinimumOut: 10n, counter: 99n };
  assert.deepEqual(decodeIncrease(encodeIncrease(p)), p);
  // Full bytes as Anchor's BorshInstructionCoder produces them for the same params (checked once against @coral-xyz/anchor 0.29).
  assert.equal(encodeIncrease(p).toString("hex"), "b855c71869ab9c387b00000000000000c801000000000000021503000000000000010a000000000000006300000000000000");
});

test("leverage above Jupiter's cap is refused", () => {
  assert.throws(() => buildOpenPosition({ owner, coin: "SOL", side: 1, sizeUsd: 2000, collateralUsd: 10, price: 190, inputPrice: 190, inputMint: "SOL" }), /caps/);
});
