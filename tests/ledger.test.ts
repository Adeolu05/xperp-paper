import { test } from "node:test";
import assert from "node:assert/strict";
import { splitFee } from "../lib/fees.ts";

test("splitFee credits the caller half of xPerp's fee above the minimum size", () => {
  assert.deepEqual(splitFee(500, 0.25, 0.5, 10), { caller: 0.125, xperp: 0.125, eligible: true });
  assert.deepEqual(splitFee(5, 0.0025, 0.5, 10), { caller: 0, xperp: 0.0025, eligible: false }); // dust tail: no share
  assert.deepEqual(splitFee(1000, 0, 0.5, 10), { caller: 0, xperp: 0, eligible: false });
  assert.deepEqual(splitFee(1000, 1, 0.3, 10), { caller: 0.3, xperp: 0.7, eligible: true });
});
