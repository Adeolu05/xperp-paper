"use client";
// One live-price source for the whole app.
//
//   Default (NEXT_PUBLIC_PRICE_SOURCE unset or "pyth"):
//     1. Pyth Hermes stream (SSE), ~400ms ticks. Same source the server uses for entries and outcomes.
//        Free public endpoint by default; set NEXT_PUBLIC_PYTH_HERMES_URL for a dedicated one.
//     2. Polling our own /api/mids (also Pyth) every 3s if the stream can't connect.
//   NEXT_PUBLIC_PRICE_SOURCE=hl: Hyperliquid websocket leads, Pyth stream, then polling, as fallbacks.
//
// Consumers get { prices, feed } where feed is "hl" | "pyth" | "poll" | "off".
import { useEffect, useRef, useState } from "react";
import { HL_WS } from "./hl";
import { fetchMids } from "./client";

export type Feed = "hl" | "pyth" | "poll" | "off";
const HERMES = process.env.NEXT_PUBLIC_PYTH_HERMES_URL ?? "https://hermes.pyth.network";
// Which feed leads. "hl" for Hyperliquid execution; "pyth" if real-money tails settle on a Pyth-priced
// venue such as Jupiter Perps. The other one stays as fallback either way.
const PRIMARY: "hl" | "pyth" = process.env.NEXT_PUBLIC_PRICE_SOURCE === "hl" ? "hl" : "pyth";

type Listener = (prices: Record<string, number>, feed: Feed) => void;

/** Singleton feed manager: many components, one set of connections. */
class LiveFeed {
  prices: Record<string, number> = {};
  feed: Feed = "off";
  private listeners = new Set<Listener>();
  private wanted = new Set<string>();
  private ws: WebSocket | null = null;
  private es: EventSource | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private hlTimer: ReturnType<typeof setTimeout> | null = null;
  private pythIds: Record<string, string> = {};
  private started = false;

  subscribe(coins: string[], fn: Listener) {
    coins.forEach((c) => this.wanted.add(c));
    this.listeners.add(fn);
    fn(this.prices, this.feed);
    if (!this.started) this.start();
    else if (this.feed === "pyth") this.restartPyth();
    return () => { this.listeners.delete(fn); if (!this.listeners.size) this.stop(); };
  }

  private emit() { for (const fn of this.listeners) fn(this.prices, this.feed); }
  private setFeed(f: Feed) { if (this.feed !== f) { this.feed = f; this.emit(); } }
  private tick(update: Record<string, number>) { Object.assign(this.prices, update); this.emit(); }

  private start() {
    this.started = true;
    if (PRIMARY === "pyth") {
      // Pyth's stream needs an API key that must stay on the server, so the browser polls /api/mids,
      // which serves whatever the server prices with (Pyth when keyed). Same numbers as entries and outcomes.
      this.startPoll();
      return;
    }
    this.startHL();
    // If HL hasn't delivered a tick within 4s, bring up Pyth alongside it.
    this.hlTimer = setTimeout(() => { if (this.feed !== "hl") this.startPyth(); }, 4000);
  }

  private startHL() {
    try {
      this.ws = new WebSocket(HL_WS);
      this.ws.onopen = () => this.ws!.send(JSON.stringify({ method: "subscribe", subscription: { type: "allMids" } }));
      this.ws.onmessage = (ev) => {
        try {
          const mids = JSON.parse(ev.data)?.data?.mids;
          if (!mids) return;
          const upd: Record<string, number> = {};
          for (const k in mids) if (!k.startsWith("@") && !k.startsWith("#")) upd[k] = Number(mids[k]);
          if (PRIMARY === "pyth" && this.feed === "pyth") return; // Pyth leads; HL is only backup
          if (this.feed !== "hl") { if (PRIMARY === "hl") this.stopPyth(); this.stopPoll(); this.setFeed("hl"); }
          this.tick(upd);
        } catch {}
      };
      this.ws.onclose = () => { this.ws = null; if (this.listeners.size) { if (this.feed === "hl") this.setFeed("off"); this.startPyth(); setTimeout(() => this.listeners.size && !this.ws && this.startHL(), 10_000); } };
      this.ws.onerror = () => this.ws?.close();
    } catch { this.startPyth(); }
  }

  private async startPyth() {
    if (this.es || (PRIMARY === "hl" && this.feed === "hl")) return;
    try {
      const need = [...this.wanted].filter((c) => !this.pythIds[c]);
      if (need.length) {
        const r = await fetch(`/api/pyth-feeds?coins=${encodeURIComponent(need.join(","))}`);
        if (r.ok) Object.assign(this.pythIds, await r.json());
      }
      const ids = [...this.wanted].map((c) => this.pythIds[c]).filter(Boolean);
      if (!ids.length) return this.startPoll();
      const url = `${HERMES}/v2/updates/price/stream?${ids.map((i) => `ids[]=${i}`).join("&")}&parsed=true&allow_unordered=true`;
      this.es = new EventSource(url);
      this.es.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data)?.parsed as { id: string; price: { price: string; expo: number } }[] | undefined;
          if (!parsed) return;
          const upd: Record<string, number> = {};
          for (const p of parsed) {
            const id = p.id.startsWith("0x") ? p.id : `0x${p.id}`;
            const px = Number(p.price.price) * Math.pow(10, p.price.expo);
            for (const [coin, fid] of Object.entries(this.pythIds)) {
              if (fid !== id) continue;
              upd[coin] = /^k[A-Z]/.test(coin) ? px * 1000 : px; // HL k-prefixed markets are per 1000 units
            }
          }
          if (PRIMARY === "hl" && this.feed === "hl") return; // HL leads; Pyth is only backup
          if (this.feed !== "pyth") { this.stopPoll(); this.setFeed("pyth"); }
          this.tick(upd);
        } catch {}
      };
      this.es.onerror = () => {
        this.stopPyth();
        if (this.feed === "hl") return;
        this.startPoll();
        // Try the stream again later; polling covers the gap.
        if (PRIMARY === "pyth") setTimeout(() => { if (this.listeners.size && !this.es) { this.stopPoll(); this.setFeed("off"); this.startPyth(); } }, 15_000);
      };
    } catch { this.startPoll(); }
  }
  private restartPyth() { this.stopPyth(); this.startPyth(); }
  private stopPyth() { this.es?.close(); this.es = null; }

  private startPoll() {
    if (this.poll || this.feed === "hl") return;
    this.setFeed("poll");
    // Background tabs (an X embed you scrolled past, a card left open) don't poll; they catch up on return.
    const run = () => { if (typeof document !== "undefined" && document.hidden) return; fetchMids([...this.wanted]).then((m) => { if (this.feed === "poll") this.tick(m); }).catch(() => {}); };
    run();
    this.poll = setInterval(run, PRIMARY === "pyth" ? 2000 : 3000);
    if (typeof document !== "undefined" && !this.vis) { this.vis = () => { if (!document.hidden) run(); }; document.addEventListener("visibilitychange", this.vis); }
  }
  private vis: (() => void) | null = null;
  private stopPoll() { if (this.poll) clearInterval(this.poll); this.poll = null; if (this.vis && typeof document !== "undefined") { document.removeEventListener("visibilitychange", this.vis); this.vis = null; } }

  private stop() {
    this.started = false;
    if (this.hlTimer) clearTimeout(this.hlTimer);
    this.ws?.close(); this.ws = null;
    this.stopPyth(); this.stopPoll();
    this.feed = "off";
  }
}

let singleton: LiveFeed | null = null;
const live = () => (singleton ??= new LiveFeed());

/** Live prices for the given coins. Re-renders on every tick. */
export function useLivePrices(coins: string[]): { prices: Record<string, number>; feed: Feed } {
  const [state, setState] = useState<{ prices: Record<string, number>; feed: Feed }>({ prices: {}, feed: "off" });
  const key = coins.join(",");
  useEffect(() => {
    if (!coins.length) return;
    return live().subscribe(coins, (prices, feed) => setState({ prices: { ...prices }, feed }));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

/** Animate a number toward its target so prices glide between ticks instead of jumping. */
export function useTween(target: number | null, ms = 320): number | null {
  const [shown, setShown] = useState<number | null>(target);
  const from = useRef<number | null>(target);
  const raf = useRef<number>(0);
  useEffect(() => {
    if (target == null) { setShown(null); from.current = null; return; }
    const start = from.current ?? target;
    if (start === target) { setShown(target); from.current = target; return; }
    const t0 = performance.now();
    const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { setShown(target); from.current = target; return; }
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      const v = start + (target - start) * e;
      setShown(v); from.current = v;
      if (k < 1) raf.current = requestAnimationFrame(step);
      else from.current = target;
    };
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [target, ms]);
  return shown;
}

export const feedLabel = (f: Feed) => ({ hl: "Hyperliquid live", pyth: "Pyth live", poll: "live", off: "connecting" }[f]);
