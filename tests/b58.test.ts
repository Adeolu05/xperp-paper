import { test } from "node:test";
import assert from "node:assert/strict";
import { encode } from "../lib/b58.ts";
// @ts-expect-error bs58 ships no types; it is only a reference implementation for this test
import bs58 from "bs58";

test("base58 encoder matches bs58 on random signatures", () => {
  for (let i = 0; i < 20; i++) {
    const bytes = new Uint8Array(64).map(() => Math.floor(Math.random() * 256));
    if (i % 5 === 0) bytes[0] = 0; // leading zero bytes become leading 1s
    assert.equal(encode(bytes), bs58.encode(bytes));
  }
});
