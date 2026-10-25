import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fetchCard, replyParams, saveDryCard, uploadCard, type MediaClient } from "../bot/card.ts";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

// A stand-in for the web app's /pnl/:id: a card for "settled", 409 for "open", HTML for "html".
async function server(): Promise<{ base: string; close: () => void }> {
  const s = http.createServer((req, res) => {
    if (req.url === "/pnl/settled") { res.writeHead(200, { "content-type": "image/png" }); res.end(PNG); return; }
    if (req.url === "/pnl/open") { res.writeHead(409, { "content-type": "application/json" }); res.end('{"error":"still open"}'); return; }
    res.writeHead(200, { "content-type": "text/html" }); res.end("<html></html>");
  });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return { base: `http://127.0.0.1:${(s.address() as { port: number }).port}`, close: () => s.close() };
}

test("fetchCard: the PNG for a settled call, null for open calls, errors and non-images", async () => {
  const { base, close } = await server();
  const logs: string[] = [];
  const log = (...a: unknown[]) => logs.push(a.join(" "));
  try {
    assert.deepEqual(await fetchCard(base, "settled", log), PNG);
    assert.equal(await fetchCard(base, "open", log), null);
    assert.equal(await fetchCard(base, "html", log), null);
    assert.equal(await fetchCard("http://127.0.0.1:1", "settled", log), null); // nothing listening
  } finally { close(); }
  assert.equal(logs.length, 3);
  assert.match(logs[0], /card open: 409/);
});

test("uploadCard: uploads as image/png, null when X refuses", async () => {
  const calls: unknown[] = [];
  const ok: MediaClient = { uploadMedia: async (media, options) => { calls.push([media, options]); return "1880000000000000001"; } };
  assert.equal(await uploadCard(ok, PNG, () => {}), "1880000000000000001");
  assert.deepEqual(calls, [[PNG, { media_type: "image/png" }]]);
  const refused: MediaClient = { uploadMedia: async () => { throw new Error("403 Forbidden"); } };
  const logs: string[] = [];
  assert.equal(await uploadCard(refused, PNG, (...a) => logs.push(a.join(" "))), null);
  assert.match(logs[0], /403 Forbidden/);
});

test("replyParams: media only when there is a media id", () => {
  assert.deepEqual(replyParams("hi", "42", "7"), { text: "hi", reply: { in_reply_to_tweet_id: "42" }, media: { media_ids: ["7"] } });
  assert.deepEqual(replyParams("hi", "42", null), { text: "hi", reply: { in_reply_to_tweet_id: "42" } });
  assert.deepEqual(replyParams("hi", "42"), { text: "hi", reply: { in_reply_to_tweet_id: "42" } });
});

test("saveDryCard: writes the card under its id", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dry-cards-"));
  const f = saveDryCard(dir, "bNKZEJs", PNG);
  assert.equal(f, path.join(dir, "bNKZEJs.png"));
  assert.deepEqual(fs.readFileSync(f), PNG);
  assert.equal(path.basename(saveDryCard(dir, "../x", PNG)), "___x.png"); // ids can't climb out of the folder
  fs.rmSync(dir, { recursive: true });
});
