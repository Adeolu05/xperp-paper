// Simulate a Jupiter Perps open against mainnet without signing or sending anything.
//   npx tsx scripts/jup-sim.ts <owner-pubkey> [coin=SOL] [side=long|short] [marginUsd=20] [lev=5] [pay=SOL|USDC]
// Uses RPC_URL if set, else Solana's public endpoint. The owner only needs to exist; no funds move.
import { Connection, PublicKey } from "@solana/web3.js";
import { buildOpenPosition, compile, STABLES, jupMarketFor } from "../lib/jup/perps";

const [ownerArg, coin = "SOL", sideArg = "long", marginArg = "20", levArg = "5", payArg] = process.argv.slice(2);
if (!ownerArg) { console.error("usage: npx tsx scripts/jup-sim.ts <owner-pubkey> [coin] [long|short] [marginUsd] [lev] [SOL|USDC]"); process.exit(1); }
const owner = new PublicKey(ownerArg);
const side: 1 | -1 = sideArg === "short" ? -1 : 1;
const marginUsd = Number(marginArg), lev = Number(levArg);
const pay = (payArg ?? (side === 1 && coin.toUpperCase() === "SOL" ? "SOL" : "USDC")) as "SOL" | "USDC";
const conn = new Connection(process.env.RPC_URL || "https://api.mainnet-beta.solana.com", "confirmed");

async function main() {
  const m = jupMarketFor(coin); if (!m) throw new Error(`${coin} is not a Jupiter market`);
  // Prices from Jupiter's price API (good enough for slippage bounds in a simulation).
  const ids = [m.mint.toBase58(), STABLES.USDC.mint.toBase58(), "So11111111111111111111111111111111111111112"].join(",");
  const px = (await (await fetch(`https://lite-api.jup.ag/price/v3?ids=${ids}`)).json()) as Record<string, { usdPrice: number }>;
  const price = px[m.mint.toBase58()].usdPrice, solPrice = px["So11111111111111111111111111111111111111112"].usdPrice;

  let minOut: bigint | null = null;
  const needsSwap = !(side === 1 && pay === coin.toUpperCase()) && !(side === -1 && pay === "USDC");
  if (needsSwap) {
    const inMint = pay === "USDC" ? STABLES.USDC.mint : m.mint, outMint = side === 1 ? m.mint : STABLES.USDC.mint;
    const amount = Math.floor((marginUsd / (pay === "USDC" ? 1 : solPrice)) * 10 ** (pay === "USDC" ? 6 : 9));
    const q = await (await fetch(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${inMint}&outputMint=${outMint}&amount=${amount}&slippageBps=100`)).json();
    minOut = BigInt(q.otherAmountThreshold);
  }
  const built = buildOpenPosition({ owner, coin, side, sizeUsd: marginUsd * lev, collateralUsd: marginUsd, price, inputPrice: pay === "USDC" ? 1 : solPrice, inputMint: pay, jupiterMinimumOut: minOut });
  console.log(`position ${built.position.toBase58()}\nrequest  ${built.positionRequest.toBase58()}\nsize $${marginUsd * lev} margin $${marginUsd} price ${price}`);
  const tx = compile(owner, built.instructions, PublicKey.default.toBase58());
  const sim = await conn.simulateTransaction(tx, { replaceRecentBlockhash: true, sigVerify: false });
  console.log(sim.value.err ? `SIMULATION FAILED: ${JSON.stringify(sim.value.err)}` : `simulation ok, ${sim.value.unitsConsumed} compute units`);
  for (const l of sim.value.logs ?? []) console.log("  " + l);
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
