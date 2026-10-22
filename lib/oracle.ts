// Live Pyth prices from MagicBlock's oracle: one websocket per server process.
// A single programSubscribe covers every feed (~120 accounts, several hundred updates a second in
// total). Each update moves the latest price and the forming 1-minute bar; changed bars are written to
// Redis every 2 seconds. instrumentation.ts starts this at boot so candles are recorded even when
// nobody is watching. Kept on globalThis: Next bundles route handlers and instrumentation separately.
import "server-only";
import { ACCOUNT_SIZE, PROGRAM, decodeAccount, feedByPda } from "./magicblock.ts";
import { BarBook, DAY, MINUTE } from "./bars.ts";
import { saveBars } from "./candles";
import { storeEnabled } from "./store";
import type { MbFeed } from "./mb-feeds.ts";

export const RPC = (process.env.MAGICBLOCK_RPC_URL || "https://us.magicblock.app").replace(/\/$/, "");
const WS = process.env.MAGICBLOCK_WS_URL || RPC.replace(/^http/, "ws");
export const STALE_MS = 60_000; // a feed that hasn't published for a minute isn't priced
const QUIET_MS = 15_000;        // no message for this long: reconnect
const FLUSH_MS = 2_000;
const EMIT_MS = 250;

interface Tick { price: number; pub: number; at: number }
type Listener = (changed: Record<string, number>) => void;

class Oracle {
  prices = new Map<string, Tick>(); // by feed coin ("BTC", "PEPE")
  // With Redis, memory only holds bars not yet written; without it, memory is the whole history.
  book = new BarBook(storeEnabled() ? 30 * MINUTE : DAY);
  connected = false;
  lastMsg = 0;
  started = false;
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private pending: Record<string, number> = {};
  private backoff = 1000;
  private flushing = false;
  private lastErr = 0;

  start() {
    if (this.started) return;
    this.started = true;
    this.connect();
    const every = (ms: number, fn: () => void) => setInterval(fn, ms).unref?.();
    every(FLUSH_MS, () => void this.flush());
    every(EMIT_MS, () => this.emit());
    every(5_000, () => { if (this.ws && Date.now() - this.lastMsg > QUIET_MS) this.drop(); });
    every(60_000, () => this.book.prune(Date.now()));
  }

  /** Receiving updates right now. */
  live() { return this.connected && Date.now() - this.lastMsg < QUIET_MS; }

  /** Latest price for a feed coin if it is fresh, else null. */
  fresh(coin: string, now = Date.now()): number | null {
    const t = this.prices.get(coin);
    return t && now - t.pub <= STALE_MS && now - t.at <= QUIET_MS ? t.price : null;
  }

  onTicks(fn: Listener) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }

  private connect() {
    let ws: WebSocket;
    try { ws = new WebSocket(WS); } catch { this.retry(); return; }
    this.ws = ws;
    this.lastMsg = Date.now();
    ws.onopen = () => ws.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "programSubscribe", params: [PROGRAM, { encoding: "base64", commitment: "processed", filters: [{ dataSize: ACCOUNT_SIZE }] }] }));
    ws.onmessage = (ev) => {
      this.lastMsg = Date.now();
      let m: { id?: number; error?: unknown; params?: { result?: { value?: { pubkey: string; account: { data: [string, string] } } } } };
      try { m = JSON.parse(String(ev.data)); } catch { return; }
      if (m.id === 1) { this.connected = !m.error; if (this.connected) this.backoff = 1000; return; }
      const v = m.params?.result?.value;
      const feed = v && feedByPda(v.pubkey);
      if (!feed) return;
      const d = decodeAccount(Buffer.from(v.account.data[0], "base64"), feed.expo);
      if (d) this.set(feed.coin, d.price, d.pub);
    };
    ws.onclose = () => { if (this.ws === ws) this.drop(); };
    ws.onerror = () => { if (this.ws === ws) this.drop(); };
  }

  /** Leave the current socket and reconnect now. On a dead connection close() sends its frame and then
   *  waits for an answer that never comes, so onclose may never fire; nothing here waits for it. */
  private drop() {
    const ws = this.ws;
    this.ws = null;
    this.connected = false;
    if (ws) { ws.onmessage = null; try { ws.close(); } catch {} }
    this.retry();
  }

  private retry() {
    setTimeout(() => this.connect(), this.backoff).unref?.();
    this.backoff = Math.min(this.backoff * 2, 30_000);
  }

  private set(coin: string, price: number, pub: number) {
    const at = Date.now();
    const prev = this.prices.get(coin);
    this.prices.set(coin, { price, pub, at });
    if (at - pub > STALE_MS) return; // a dead feed re-sending an old price isn't a trade
    this.book.tick(coin, price, at);
    if (!prev || prev.price !== price) this.pending[coin] = price;
  }

  private emit() {
    if (!Object.keys(this.pending).length) return;
    const batch = this.pending;
    this.pending = {};
    for (const fn of this.listeners) { try { fn(batch); } catch {} }
  }

  private async flush() {
    if (this.flushing) return;
    const items = this.book.takeChanged();
    if (!items.length) return;
    this.flushing = true;
    try { await saveBars(items); }
    catch (e) {
      this.book.markChanged(items); // the bars are still in memory; the next flush writes them
      if (Date.now() - this.lastErr > 60_000) { this.lastErr = Date.now(); console.error("[oracle] candle write failed:", (e as Error).message); }
    } finally { this.flushing = false; }
  }
}

const g = globalThis as unknown as { __xperpOracle?: Oracle };
/** The process-wide oracle. Starts it unless this is the build. */
export function oracle(): Oracle {
  const o = (g.__xperpOracle ??= new Oracle());
  if (!o.started && process.env.NEXT_PHASE !== "phase-production-build") o.start();
  return o;
}

/** Read feeds straight from the rollup over HTTP (used while the websocket is down or warming up). */
export async function fetchLatest(feeds: MbFeed[]): Promise<Map<string, { price: number; pub: number }>> {
  const out = new Map<string, { price: number; pub: number }>();
  for (let i = 0; i < feeds.length; i += 100) {
    const chunk = feeds.slice(i, i + 100);
    const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getMultipleAccounts", params: [chunk.map((f) => f.pda), { encoding: "base64" }] }) });
    if (!r.ok) throw new Error(`magicblock ${r.status}`);
    const j = (await r.json()) as { result?: { value: ({ data: [string, string] } | null)[] }; error?: { message: string } };
    if (!j.result) throw new Error(j.error?.message ?? "magicblock: no result");
    j.result.value.forEach((a, k) => {
      const d = a && decodeAccount(Buffer.from(a.data[0], "base64"), chunk[k].expo);
      if (d) out.set(chunk[k].coin, d);
    });
  }
  return out;
}
