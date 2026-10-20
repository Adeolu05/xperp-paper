import { test } from "node:test";
import assert from "node:assert/strict";
import { sideFromLevels } from "../lib/position.ts";

process.env.LLM_PARSER_KEY = "test"; // read when the module loads, so import it after
const { amountsIn, parseCallSmart, statedSides, validateLlm } = await import("../lib/llmParse.ts");

const M = ["BTC", "ETH", "SOL", "kPEPE"];
/** A fake model endpoint that answers with `content`. */
const model = (content: unknown) => (async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }))) as unknown as typeof fetch;
const down = (async () => { throw new Error("timeout"); }) as unknown as typeof fetch;

test("validateLlm accepts a clean answer and maps to a known market", () => {
  assert.deepEqual(validateLlm({ coin: "btc", side: "long", leverage: 20, tp: 90000, sl: 75000 }, M), { coin: "BTC", side: 1, leverage: 20, tp: 90000, sl: 75000, tpPct: null, slPct: null });
  assert.deepEqual(validateLlm({ coin: "PEPE", side: "short", leverage: null, tp: null, sl: null }, M), { coin: "kPEPE", side: -1, leverage: 1, tp: null, sl: null, tpPct: null, slPct: null });
  assert.deepEqual(validateLlm({ coin: "ETH/USDT", side: "buy", leverage: "10", tp: "3k", sl: null }, M), { coin: "ETH", side: 1, leverage: 10, tp: 3000, sl: null, tpPct: null, slPct: null });
  assert.deepEqual(validateLlm({ coin: "BTC", side: null, tp: 80000 }, M), { coin: "BTC", side: null, leverage: 1, tp: 80000, sl: null, tpPct: null, slPct: null }); // no direction: decided later
});

test("validateLlm rejects made-up or unusable answers", () => {
  assert.equal(validateLlm({ call: false, coin: null }, M), "none");
  assert.equal(validateLlm({ coin: null, side: null, leverage: null, tp: null, sl: null }, M), null);
  assert.equal(validateLlm({ coin: "GUYS", side: "long" }, M), null);            // not a market
  assert.equal(validateLlm({ coin: "BTC", side: "long", leverage: 5000 }, M), null);
  const neg = validateLlm({ coin: "BTC", side: "long", tp: -5 }, M);
  assert.ok(neg && neg !== "none" && neg.tp === null);                          // negative price dropped
  const made = validateLlm({ coin: "BTC", side: "long", leverage: 20, tp: 95000, sl: 76000 }, M, "long btc 20x tp 90k sl 76000");
  assert.ok(made && made !== "none" && made.tp === null && made.sl === 76000);  // 95000 isn't in the post
});

test("amountsIn reads the numbers people write", () => {
  assert.deepEqual([...amountsIn("long BTC 100x tp 90k sl 76000")].sort((a, b) => a - b), [100, 76000, 90000]);
  assert.deepEqual([...amountsIn("btc to $1.2m, stop $76,000 https://t.co/a9")].sort((a, b) => a - b), [76000, 1200000]);
});

test("statedSides finds every direction word", () => {
  assert.deepEqual([...statedSides("@xPerpBot long BTC 100x")], [1]);
  assert.deepEqual([...statedSides("I bet btc will hit 80k")], []);
  assert.deepEqual([...statedSides("short squeeze incoming, longing btc")].sort(), [-1, 1]);
  assert.deepEqual([...statedSides("@shortbread long eth")], [1]); // handles aren't words
});

test("sideFromLevels: target above the price is a long, below is a short", () => {
  assert.equal(sideFromLevels(80000, null, 82500), -1);
  assert.equal(sideFromLevels(90000, 76000, 82500), 1);
  assert.equal(sideFromLevels(null, 85000, 82500), -1);
  assert.equal(sideFromLevels(null, null, 82500), null);
});

test("smart parse: the model agrees with the rules on a plain call", async () => {
  const r = await parseCallSmart("@xPerpBot long BTC 100x tp 90k sl 76000", M, model({ call: true, coin: "BTC", side: "long", leverage: 100, tp: 90000, sl: 76000 }));
  assert.deepEqual(r, { coin: "BTC", side: 1, leverage: 100, tp: 90000, sl: 76000, tpPct: null, slPct: null, lean: 1, via: "rules" });
});

test("smart parse: a price call with no side leaves the side to the live price", async () => {
  // Models say "long" here even with BTC above 80k, so their side is only a lean.
  const r = await parseCallSmart("@xPerpBot I bet btc will hit 80k.. does a tp 80k btc", M, model({ call: true, coin: "BTC", side: "long", leverage: null, tp: 80000, sl: null }));
  assert.deepEqual(r, { coin: "BTC", side: null, leverage: 1, tp: 80000, sl: null, tpPct: null, slPct: null, lean: 1, via: "llm" });
});

test("smart parse: the model wins when the post names both sides", async () => {
  const r = await parseCallSmart("@xPerpBot short squeeze incoming, long btc 10x", M, model({ call: true, coin: "BTC", side: "long", leverage: 10, tp: null, sl: null }));
  assert.ok(!("error" in r) && r.side === 1 && r.via === "llm"); // the rules alone would have read "short"
});

test("smart parse: questions don't open positions", async () => {
  const r = await parseCallSmart("@xPerpBot is long btc 20x a good idea?", M, model({ call: false, coin: null, side: null, leverage: null, tp: null, sl: null }));
  assert.ok("error" in r && r.notCall); // the bot stays quiet instead of paying for a reply
});

test("smart parse: the rules decide when the model is down", async () => {
  const r = await parseCallSmart("@xPerpBot long eth 5x", M, down);
  assert.deepEqual(r, { coin: "ETH", side: 1, leverage: 5, tp: null, sl: null, tpPct: null, slPct: null, lean: null, via: "rules" });
});

test("smart parse: \"tp 3x\" and \"sl 50%\" stay returns even when the model reads them as prices", async () => {
  const r = await parseCallSmart("@xPerpBot long SOL 1000x tp 3x sl 50%", M, model({ call: true, coin: "SOL", side: "long", leverage: 1000, tp: 3, sl: 50 }));
  assert.ok(!("error" in r));
  assert.deepEqual([r.tp, r.tpPct, r.sl, r.slPct, r.leverage, r.via], [null, 200, null, -50, 1000, "rules"]);
});
