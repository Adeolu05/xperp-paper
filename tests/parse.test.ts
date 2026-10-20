import { test } from "node:test";
import assert from "node:assert/strict";
import { baseSymbol, parseCall, type ParsedCall } from "../lib/parse.ts";

// Messy real-world phrasings. Each row: text, coin, side, leverage, tp, sl. coin null = must fail to parse.
const CORPUS: [string, string | null, (1 | -1)?, number?, (number | null)?, (number | null)?][] = [
  ["@xPerpBot long BTC 20x tp 90k sl 75k", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot short $ETH x10 target 3000 stop 3400", "ETH", -1, 10, 3000, 3400],
  ["@xPerpBot buy sol 5x", "SOL", 1, 5, null, null],
  ["@xPerpBot open 50x long on hype tp 60 sl 48", "HYPE", 1, 50, 60, 48],
  ["@xPerpBot longing btc here 20x, tp 90k sl 75k", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot shorting eth 10x sl 4200", "ETH", -1, 10, null, 4200],
  ["@xPerpBot BTC/USDT long 20x tp 90000 sl 75000", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot long BTCUSDT 25x", "BTC", 1, 25, null, null],
  ["@xPerpBot ETH-USD short 3x", "ETH", -1, 3, null, null],
  ["@xPerpBot long btc lev 20 tp 90k sl 75k", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot long btc leverage 20 tp 90k", "BTC", 1, 20, 90000, null],
  ["@xPerpBot long btc 20 x tp 90k", "BTC", 1, 20, 90000, null],
  ["@xPerpBot long btc 20X TP 90K SL 75K", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot long btc 20x tp1 90k tp2 95k sl 75k", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot long btc 20x take profit at 90k stop at 75k", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot long btc 20x take profit: $90,000 stop loss: $75,000", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot long btc 20x target 90k stoploss 75k", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot long btc 20x tp 90k sl 75k https://t.co/abc123", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot guys im going long btc 20x tp 90k sl 75k", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot ok let's do it. long btc 20x", "BTC", 1, 20, null, null],
  ["@xPerpBot long #btc 20x", "BTC", 1, 20, null, null],
  ["@xPerpBot #crypto long btc 20x", "BTC", 1, 20, null, null],
  ["@xPerpBot long bitcoin 20x", "BTC", 1, 20, null, null],
  ["@xPerpBot short solana 5x tp 150 sl 200", "SOL", -1, 5, 150, 200],
  ["@xPerpBot btc long 20x 🚀🚀 tp 90k", "BTC", 1, 20, 90000, null],
  ["@xPerpBot Long BTC 20x, TP: 90k, SL: 75k", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot long btc 20x entry 80k tp 90k sl 75k", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot long btc 20x tp 1.2m", "BTC", 1, 20, 1200000, null],
  ["@xPerpBot short doge 10x tp 0.15 sl 0.25", "DOGE", -1, 10, 0.15, 0.25],
  ["@xPerpBot long xrp 20x tp 2.8 sl 2.1", "XRP", 1, 20, 2.8, 2.1],
  ["@xPerpBot long btc 20x sl 75k tp 90k", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot long btc 20x tp 90k sl 75k pls work", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot @someone long btc 20x tp 90k sl 75k", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot long btc with 20x tp 90k sl 75k", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot long btc 20x tp 90k sl 75k. not financial advice", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot long 20x btc", "BTC", 1, 20, null, null],
  ["@xPerpBot 20x long btc", "BTC", 1, 20, null, null],
  ["@xPerpBot short ETH 10x tp @ 3000 sl @ 3400", "ETH", -1, 10, 3000, 3400],
  ["@xPerpBot long btc 20x tp 90k sl 75k \n\nlfg", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot long $btc 20x tp 90k sl 75k", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot long bnb 10x", "BNB", 1, 10, null, null],
  ["@xPerpBot long pyth 10x", "PYTH", 1, 10, null, null],
  ["@xPerpBot long btc 20x tp 90k sl 75k 👇 https://x.com/x/status/1", "BTC", 1, 20, 90000, 75000],
  ["@xPerpBot is this thing real", null],
  ["@xPerpBot how does this work?", null],
  ["@xPerpBot long 20x tp 90k", null],
];

test("parseCall: corpus", () => {
  for (const [text, coin, side, lev, tp, sl] of CORPUS) {
    const r = parseCall(text);
    if (coin === null) { assert.ok("error" in r, `${text} should not parse: ${JSON.stringify(r)}`); continue; }
    assert.deepEqual(r, { coin, side, leverage: lev, tp, sl, tpPct: null, slPct: null }, text);
  }
});

test("parseCall: known markets win over guesses", () => {
  const markets = ["BTC", "ETH", "SOL", "kPEPE", "HYPE"];
  assert.equal((parseCall("@xPerpBot sending it long btc 20x", { markets }) as { coin: string }).coin, "BTC");
  assert.equal((parseCall("@xPerpBot long pepe 10x", { markets }) as { coin: string }).coin, "kPEPE");
  assert.equal((parseCall("@xPerpBot long kpepe 10x", { markets }) as { coin: string }).coin, "kPEPE");
  assert.equal((parseCall("@xPerpBot long eth and btc 5x", { markets }) as { coin: string }).coin, "ETH");
  // Unknown coin still comes through so the API can say "no price for X" instead of guessing wrong.
  assert.equal((parseCall("@xPerpBot long wif 5x", { markets }) as { coin: string }).coin, "WIF");
});

test("parseCall: a target or stop as a return on margin", () => {
  assert.deepEqual(parseCall("@xPerpBot long SOL 1000x tp 3x"), { coin: "SOL", side: 1, leverage: 1000, tp: null, sl: null, tpPct: 200, slPct: null });
  assert.deepEqual(parseCall("@xPerpBot short eth 20x tp 150% sl 50%"), { coin: "ETH", side: -1, leverage: 20, tp: null, sl: null, tpPct: 150, slPct: -50 });
  assert.deepEqual(parseCall("@xPerpBot long btc 20x tp 2.5X sl 75k"), { coin: "BTC", side: 1, leverage: 20, tp: null, sl: 75000, tpPct: 150, slPct: null });
  // "tp 3x" is never read as the leverage, wherever the leverage sits or when there is none.
  assert.equal((parseCall("@xPerpBot long btc tp 3x") as ParsedCall).leverage, 1);
  assert.equal((parseCall("@xPerpBot long btc tp 2x 50x") as ParsedCall).leverage, 50);
  assert.match((parseCall("@xPerpBot long btc 20x tp 1x") as { error: string }).error, /more than 1x/);
  assert.match((parseCall("@xPerpBot long btc 20x sl 100%") as { error: string }).error, /under 100%/);
});

test("baseSymbol strips quote suffixes", () => {
  assert.equal(baseSymbol("BTC/USDT"), "BTC");
  assert.equal(baseSymbol("eth-usd"), "ETH");
  assert.equal(baseSymbol("SOLUSDC"), "SOL");
  assert.equal(baseSymbol("HYPE"), "HYPE");
  assert.equal(baseSymbol("USDT"), "USDT");
});
