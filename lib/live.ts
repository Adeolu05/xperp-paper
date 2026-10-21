"use client";
// One live-price source for the whole app: our server's /api/stream (server-sent events), which relays
// the Pyth prices the server reads from MagicBlock (lib/oracle.ts). Same numbers as entries and outcomes.
// If the stream can't connect, poll /api/mids every 2s and try the stream again later.
// Hidden tabs (an X embed you scrolled past, a card left open) drop the stream and catch up on return.
//
// Consumers get { prices, feed } where feed is "live" | "poll" | "off".
import { useEffect, useRef, useState } from "react";
import { fetchMids } from "./client";

export type Feed = "live" | "poll" | "off";

type Listener = (prices: Record<string, number>, feed: Feed) => void;

/** Singleton feed manager: many components, one connection. */
class LiveFeed {
  prices: Record<string, number> = {};
  feed: Feed = "off";
  private listeners = new Set<Listener>();
  private wanted = new Set<string>();
  private es: EventSource | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private vis: (() => void) | null = null;
  private started = false;

  subscribe(coins: string[], fn: Listener) {
    const before = this.wanted.size;
    coins.forEach((c) => this.wanted.add(c));
    this.listeners.add(fn);
    fn(this.prices, this.feed);
    if (!this.started) this.start();
    else if (this.wanted.size > before && this.es) { this.closeStream(); this.openStream(); } // new coins: reopen with the full list
    return () => { this.listeners.delete(fn); if (!this.listeners.size) this.stop(); };
  }

  private emit() { for (const fn of this.listeners) fn(this.prices, this.feed); }
  private setFeed(f: Feed) { if (this.feed !== f) { this.feed = f; this.emit(); } }
  private tick(update: Record<string, number>) { Object.assign(this.prices, update); this.emit(); }

  private start() {
    this.started = true;
    if (typeof document !== "undefined") {
      this.vis = () => {
        if (document.hidden) { this.closeStream(); this.stopPoll(); if (this.retry) clearTimeout(this.retry); this.retry = null; this.setFeed("off"); }
        else if (!this.es && !this.poll) this.openStream();
      };
      document.addEventListener("visibilitychange", this.vis);
      if (document.hidden) return;
    }
    this.openStream();
  }

  private openStream() {
    if (this.es || !this.wanted.size) return;
    let es: EventSource;
    try { es = new EventSource(`/api/stream?coins=${encodeURIComponent([...this.wanted].join(","))}`); }
    catch { this.startPoll(); return; }
    this.es = es;
    es.onmessage = (ev) => {
      try {
        const upd = JSON.parse(ev.data) as Record<string, number>;
        if (this.feed !== "live") { this.stopPoll(); this.setFeed("live"); }
        this.tick(upd);
      } catch {}
    };
    es.onerror = () => {
      if (this.es !== es) return;
      this.closeStream();
      this.startPoll();
      // Polling covers the gap; try the stream again in a bit.
      if (!this.retry) this.retry = setTimeout(() => { this.retry = null; if (this.listeners.size && !document.hidden) { this.stopPoll(); this.openStream(); } }, 10_000);
    };
  }
  private closeStream() { this.es?.close(); this.es = null; }

  private startPoll() {
    if (this.poll) return;
    this.setFeed("poll");
    const run = () => { if (typeof document !== "undefined" && document.hidden) return; fetchMids([...this.wanted]).then((m) => { if (this.feed === "poll") this.tick(m); }).catch(() => {}); };
    run();
    this.poll = setInterval(run, 2000);
  }
  private stopPoll() { if (this.poll) clearInterval(this.poll); this.poll = null; }

  private stop() {
    this.started = false;
    this.closeStream(); this.stopPoll();
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    if (this.vis && typeof document !== "undefined") document.removeEventListener("visibilitychange", this.vis);
    this.vis = null;
    this.wanted.clear();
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

export const feedLabel = (f: Feed) => ({ live: "Pyth live", poll: "live", off: "connecting" }[f]);
