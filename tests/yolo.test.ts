import { test } from "node:test";
import assert from "node:assert/strict";
import { buildOpen, ownerState, positionSize, YoloApiError, yoloErrorText } from "../lib/jup/yolo.ts";

// Answers yolo-api.jup.ag calls from a table instead of the network, and keeps what was posted.
function stubFetch(routes: Record<string, { status?: number; body: unknown }>) {
  const posted: unknown[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const path = String(url).replace("https://yolo-api.jup.ag", "");
    if (init?.body) posted.push(JSON.parse(String(init.body)));
    const r = routes[path];
    if (!r) throw new Error(`unexpected ${path}`);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as typeof fetch;
  return { posted, restore: () => { globalThis.fetch = real; } };
}

const OWNER = "4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T";

test("ownerState reads 6-decimal USD, 12-decimal prices and seconds, and skips unknown markets", async () => {
  const s = stubFetch({
    [`/users/${OWNER}`]: {
      body: {
        queued: "1500000",
        positions: [
          { address: "PosA", id: "7", market: "Ew8sRjpuBttpmhSUeaAn4dLAegWnz55AuafVcGuojCPS", isLong: true, margin: "10000000", notional: "10000000000", entryPrice: "187250000000000", updateTime: "1761000000" },
          { address: "PosB", id: "8", market: "96E5JtQRH3BEmQ9vx2Y2cWLe7bq3ZqjCSeJuNeziniAQ", isLong: false, margin: "5000000", notional: "2500000000", entryPrice: "3900500000000000", updateTime: "1761000100" },
          { address: "PosC", id: "9", market: "SomeOtherMarket1111111111111111111111111111", isLong: true, margin: "1", notional: "1", entryPrice: "1", updateTime: "1" },
        ],
      },
    },
  });
  try {
    const o = await ownerState(OWNER);
    assert.equal(o.queuedUsd, 1.5);
    assert.equal(o.positions.length, 2);
    assert.deepEqual(o.positions[0], { address: "PosA", id: "7", coin: "SOL", side: 1, marginUsd: 10, sizeUsd: 10_000, leverage: 1000, entry: 187.25, openedAt: 1_761_000_000_000 });
    assert.equal(o.positions[1].coin, "ETH");
    assert.equal(o.positions[1].side, -1);
    assert.equal(o.positions[1].leverage, 500);
    assert.equal(o.positions[1].entry, 3900.5);
  } finally {
    s.restore();
  }
});

test("positionSize falls back to history once the position is closed", async () => {
  const s = stubFetch({
    [`/users/${OWNER}`]: { body: { queued: "0", positions: [] } },
    [`/history/${OWNER}/positions?limit=25`]: { body: [{ positionId: "7", notional: "6000000000" }] },
  });
  try {
    assert.equal(await positionSize(OWNER, "7"), 6000);
    assert.equal(await positionSize(OWNER, "8"), null);
  } finally {
    s.restore();
  }
});

test("buildOpen sends margin in 6-decimal units and the side as long", async () => {
  const s = stubFetch({ "/transactions/build": { body: { serializedTxBase64: "AA==", buildToken: "t", positionId: "12" } } });
  try {
    const b = await buildOpen(OWNER, "BTC", -1, 700, 12.5);
    assert.deepEqual(b, { tx: "AA==", buildToken: "t", positionId: "12" });
    assert.deepEqual(s.posted[0], { action: "open", owner: OWNER, market: "BTC", leverage: 700, long: false, margin: "12500000", transactionVersion: 0 });
  } finally {
    s.restore();
  }
});

test("an API error carries its code, and the code gets a readable message", async () => {
  const s = stubFetch({ "/transactions/build": { status: 400, body: { error: "insufficient_balance" } } });
  try {
    await assert.rejects(buildOpen(OWNER, "SOL", 1, 500, 5), (e: unknown) => e instanceof YoloApiError && e.code === "insufficient_balance" && e.status === 400);
  } finally {
    s.restore();
  }
  assert.match(yoloErrorText("insufficient_balance"), /JupUSD/);
  assert.equal(yoloErrorText("weird"), "Jupiter YOLO answered: weird.");
});
