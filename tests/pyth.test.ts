import { test } from "node:test";
import assert from "node:assert/strict";

// Stub Pyth's two APIs with their real response shapes.
const FEEDS = [
  { id: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43", attributes: { symbol: "Crypto.BTC/USD" } },
  { id: "0xd69731a2e74ac1ce884fc3890f7ee324b6deb66147055249568869ed700882e4", attributes: { symbol: "Crypto.PEPE/USD" } },
  { id: "aaa", attributes: { symbol: "Equity.US.AAPL/USD" } },
];
process.env.PYTH_API_KEY = "test-key";
const seenAuth: string[] = [];
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  const u = String(url);
  const h = (init?.headers ?? {}) as Record<string, string>;
  if (h.authorization) seenAuth.push(h.authorization);
  const body =
    u.includes("/v2/price_feeds") ? FEEDS :
    u.includes("/v2/updates/price/latest") ? { parsed: [
      { id: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43", price: { price: "8190550000000", expo: -8 } },
      { id: "d69731a2e74ac1ce884fc3890f7ee324b6deb66147055249568869ed700882e4", price: { price: "1023", expo: -8 } },
    ] } :
    u.includes("/v1/real_time/history?") ? { s: "ok", t: [1792300000, 1792300060], o: [1, 2], h: [3, 4], l: [0.5, 1.5], c: [2, 3] } :
    null;
  return new Response(JSON.stringify(body), { status: body ? 200 : 404 });
}) as typeof fetch;

const pyth = await import("../lib/pyth.ts");

test("pyth: mids map HL names, scale k-markets by 1000, skip markets without a feed", async () => {
  const m = await pyth.getMids(["BTC", "kPEPE", "NOFEED"]);
  assert.equal(m.BTC, 81905.5);
  assert.ok(Math.abs(m.kPEPE - 0.01023) < 1e-12);
  assert.equal(m.NOFEED, undefined);
});

test("pyth: candles come back in ms with OHLC, scaled for k-markets", async () => {
  const c = await pyth.getCandles("kPEPE", 1792300000000, 1792300120000, "1m");
  assert.equal(c.length, 2);
  assert.deepEqual(c[0], { t: 1792300000000, o: 1000, h: 3000, l: 500, c: 2000 });
});

test("pyth: KAITO-style names are not mistaken for k-markets", () => {
  assert.deepEqual(pyth.baseOf("KAITO"), { base: "KAITO", mult: 1 });
  assert.deepEqual(pyth.baseOf("kBONK"), { base: "BONK", mult: 1000 });
});

test("pyth: the API key is sent as a bearer header", () => {
  assert.ok(seenAuth.includes("Bearer test-key"));
});

test("pyth: a feed the key can't use is isolated instead of failing the whole batch", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("/v2/updates/price/latest")) {
      if (u.includes("d69731a2")) return new Response("{}", { status: 403 }); // PEPE not in plan
      return new Response(JSON.stringify({ parsed: [{ id: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43", price: { price: "8000000000000", expo: -8 } }] }), { status: 200 });
    }
    return real(url, init);
  }) as typeof fetch;
  const m = await pyth.getMids(["BTC", "kPEPE"]);
  assert.equal(m.BTC, 80000);
  assert.equal(m.kPEPE, undefined);
  globalThis.fetch = real;
});
