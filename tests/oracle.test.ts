// MagicBlock price decoding and the candles we record from it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACCOUNT_SIZE, decodeAccount, feedFor, scaled, TRADABLE } from "../lib/magicblock.ts";
import { BarBook, bucket, MERGE_LUA, mergeBar, packBar, unpackBar, type Bar } from "../lib/bars.ts";

const account = (raw: bigint, pubSec: number) => {
  const b = Buffer.alloc(ACCOUNT_SIZE);
  b.writeBigInt64LE(raw, 73);
  b.writeBigInt64LE(BigInt(pubSec), 93);
  return b;
};

test("decodeAccount reads price and publish time without float noise", () => {
  assert.deepEqual(decodeAccount(account(9_512_345_678_901n, 1_760_000_000), -8), { price: 95123.45678901, pub: 1_760_000_000_000 });
  assert.equal(decodeAccount(account(319_500n, 1), -11)?.price, 0.000003195); // BONK-sized
  assert.equal(decodeAccount(account(0n, 1), -8), null);
  assert.equal(decodeAccount(Buffer.alloc(100), -8), null);
});

test("feedFor maps old 1000x names and skips stablecoins", () => {
  assert.equal(feedFor("BTC")?.mult, 1);
  assert.equal(feedFor("kPEPE")?.feed.coin, "PEPE");
  assert.equal(feedFor("kPEPE")?.mult, 1000);
  assert.equal(feedFor("USDC"), null);
  assert.equal(feedFor("NOPE"), null);
  assert.ok(TRADABLE.some((f) => f.coin === "SOL"));
});

const bar = (t: number, o: number, h: number, l: number, c: number, first: number, last: number): Bar => ({ t, o, h, l, c, first, last });

test("mergeBar keeps the earliest open and the latest close, in either order", () => {
  const a = bar(0, 10, 12, 9, 11, 5, 20);
  const b = bar(0, 11, 15, 10, 14, 25, 50);
  const want = bar(0, 10, 15, 9, 14, 5, 50);
  assert.deepEqual(mergeBar(a, b), want);
  assert.deepEqual(mergeBar(b, a), want);
  assert.deepEqual(mergeBar(want, a), want); // repeating a write changes nothing
});

test("BarBook builds 1-minute bars and reports only what changed", () => {
  const book = new BarBook();
  book.tick("BTC", 100, 60_000);
  book.tick("BTC", 105, 60_500);
  book.tick("BTC", 98, 61_000);
  book.tick("BTC", 101, 120_000);
  const ch = book.takeChanged();
  assert.equal(ch.length, 2);
  assert.deepEqual(ch.find((x) => x.bar.t === 60_000)?.bar, bar(60_000, 100, 105, 98, 98, 60_000, 61_000));
  assert.equal(book.takeChanged().length, 0);
  book.tick("BTC", 102, 121_000);
  assert.deepEqual(book.takeChanged().map((x) => x.bar.t), [120_000]);
  book.prune(120_000 + 86_400_000 - 30_000);
  assert.deepEqual(book.range("BTC", 0, Infinity).map((b) => b.t), [120_000]);
});

test("bucket folds 1-minute bars into wider ones", () => {
  const m = [bar(0, 1, 2, 1, 2, 0, 50_000), bar(60_000, 2, 5, 2, 4, 60_000, 110_000), bar(300_000, 4, 4, 3, 3, 300_000, 310_000)];
  assert.deepEqual(bucket(m, 300_000), [bar(0, 1, 5, 1, 4, 0, 110_000), bar(300_000, 4, 4, 3, 3, 300_000, 310_000)]);
});

test("packBar and unpackBar round-trip, tiny prices included", () => {
  const b = bar(60_000, 0.000003195, 0.0000032, 0.0000031, 0.0000031, 60_001, 60_900);
  assert.deepEqual(unpackBar(60_000, packBar(b)), b);
  assert.equal(unpackBar(0, "1|2|3"), null);
});

// The same merge inside Redis. Needs a Redis to talk to: set REDIS_TEST_URL (e.g. redis://localhost:6379).
test("MERGE_LUA merges like mergeBar", { skip: !process.env.REDIS_TEST_URL && "REDIS_TEST_URL not set" }, async () => {
  const { default: Redis } = await import("ioredis");
  const r = new Redis(process.env.REDIS_TEST_URL!);
  const k = `test:px:${Date.now()}`;
  try {
    const write = (b: Bar) => { const [o, h, l, c, fi, la] = packBar(b).split("|"); return r.eval(MERGE_LUA, 1, k, String(b.t), o, h, l, c, fi, la, 60); };
    const a = bar(0, 10, 12, 9, 11, 5, 20), b = bar(0, 11, 15, 10, 14, 25, 50);
    await write(b);
    await write(a);
    await write(a);
    assert.deepEqual(unpackBar(0, (await r.hget(k, "0"))!), mergeBar(a, b));
    assert.ok((await r.ttl(k)) > 0);
  } finally {
    await r.del(k);
    r.disconnect();
  }
});

test("scaled prices carry no float noise", () => {
  assert.equal(scaled(0.0000046709, 1000), 0.0046709);
  assert.equal(scaled(84650.64268075, 1), 84650.64268075);
});
