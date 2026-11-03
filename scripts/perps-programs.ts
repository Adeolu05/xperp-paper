// Which programs does a Jupiter Perps transaction call? Builds opens through Jupiter's Perps API for a wallet
// (nothing is signed or sent) and prints the program ids, so the allow-list in app/api/real/perps/trade/route.ts
// can be confirmed before PERPS_STRICT_PROGRAMS=1 is set.
//   npx tsx scripts/perps-programs.ts <wallet-with-about-25-USDC-and-0.3-SOL>
// Exchange hot wallets tend to fail Jupiter's simulation for the USDC cases; use an ordinary wallet.
import { VersionedTransaction } from "@solana/web3.js";
import { buildPerpsOpen } from "../lib/jup/perpsApi";

const wallet = process.argv[2];
if (!wallet) { console.error("usage: npx tsx scripts/perps-programs.ts <wallet>"); process.exit(1); }

const cases = [
  { coin: "SOL", side: 1, pay: "SOL", amount: 250_000_000n, label: "SOL long paid in SOL (no swap)" },
  { coin: "SOL", side: -1, pay: "USDC", amount: 20_000_000n, label: "SOL short paid in USDC (no swap)" },
  { coin: "BTC", side: 1, pay: "USDC", amount: 20_000_000n, label: "BTC long paid in USDC (swap into wBTC)" },
  { coin: "ETH", side: -1, pay: "SOL", amount: 250_000_000n, label: "ETH short paid in SOL (swap into USDC)" },
] as const;

async function main() {
  const seen = new Set<string>();
  for (const c of cases) {
    try {
      const built = await buildPerpsOpen({ wallet, coin: c.coin, side: c.side, leverage: 5, pay: c.pay, amount: c.amount });
      const tx = VersionedTransaction.deserialize(Buffer.from(built.tx, "base64"));
      const keys = tx.message.staticAccountKeys.map((k) => k.toBase58());
      const programs = [...new Set(tx.message.compiledInstructions.map((ix) => keys[ix.programIdIndex]))];
      programs.forEach((p) => seen.add(p));
      console.log(`\n${c.label}\n  ${programs.join("\n  ")}`);
    } catch (e) {
      console.log(`\n${c.label}\n  could not build: ${(e as Error).message}`);
    }
  }
  console.log(`\nAll programs seen:\n  ${[...seen].join("\n  ")}`);
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
