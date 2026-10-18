import { test } from "node:test";
import assert from "node:assert/strict";
import { validateLlm } from "../lib/llmParse.ts";

const M = ["BTC", "ETH", "SOL", "kPEPE"];

test("validateLlm accepts a clean answer and maps to a known market", () => {
  assert.deepEqual(validateLlm({ coin: "btc", side: "long", leverage: 20, tp: 90000, sl: 75000 }, M), { coin: "BTC", side: 1, leverage: 20, tp: 90000, sl: 75000 });
  assert.deepEqual(validateLlm({ coin: "PEPE", side: "short", leverage: null, tp: null, sl: null }, M), { coin: "kPEPE", side: -1, leverage: 1, tp: null, sl: null });
  assert.deepEqual(validateLlm({ coin: "ETH/USDT", side: "buy", leverage: "10", tp: "3000", sl: null }, M), { coin: "ETH", side: 1, leverage: 10, tp: 3000, sl: null });
});

test("validateLlm rejects made-up or unusable answers", () => {
  assert.equal(validateLlm({ coin: null, side: null, leverage: null, tp: null, sl: null }, M), null);
  assert.equal(validateLlm({ coin: "GUYS", side: "long" }, M), null);            // not a market
  assert.equal(validateLlm({ coin: "BTC", side: "maybe" }, M), null);            // no side
  assert.equal(validateLlm({ coin: "BTC", side: "long", leverage: 5000 }, M), null);
  assert.equal(validateLlm({ coin: "BTC", side: "long", tp: -5 }, M)?.tp, null); // negative price dropped
});
