import { test } from "node:test";
import assert from "node:assert/strict";
import { readTail, tailLink } from "../bot/tail.ts";

test("tail replies, with and without a size", () => {
  for (const [s, usd] of [["@xPerpBot tail", null], ["@coon @xPerpBot Tail!", null], ["tail this", null], ["@xPerpBot tail $25", 25], ["tail 25", 25], ["tail$25", 25], ["tail it with $25.50", 25.5], ["tail 40 usdc", 40], ["tail $1,500", 1500], ["tail 1.5k", 1500], ["tail $0", 0]] as const) assert.deepEqual(readTail(s), { usd }, s);
});

test("anything else isn't a tail", () => {
  for (const s of ["tail 25x", "tail $25 long btc", "tail -25", "tailing $25", "long btc 20x", "tail 25 or 50", "don't tail $25", "tail $1e9"]) assert.equal(readTail(s), null, s);
});

test("the link carries a usable size, and explains one it can't use", () => {
  assert.equal(tailLink("https://x.app", "abc", 20, 25).url, "https://x.app/p/abc?amt=25#tail");
  assert.equal(tailLink("https://x.app", "abc", 20, null).url, "https://x.app/p/abc#tail");
  const small = tailLink("https://x.app", "abc", 20, 5);
  assert.equal(small.url, "https://x.app/p/abc#tail");
  assert.match(small.line, /\$10/);
  assert.equal(tailLink("https://x.app", "abc", 500, 5).url, "https://x.app/p/abc?amt=5#tail");
  assert.equal(tailLink("https://x.app", "abc", 20, 1000).url, "https://x.app/p/abc?amt=1000#tail");
  assert.match(tailLink("https://x.app", "abc", 20, 1001).line, /\$1,000/);
  assert.equal(tailLink("https://x.app", "abc", 20, 1001).url, "https://x.app/p/abc#tail");
});
