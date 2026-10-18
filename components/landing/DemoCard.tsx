"use client";
// Landing-page fallback when the store has no live call to show: a BTC 20x long opened
// "now" at the live price, so the hero is still a real moving card.
import { useEffect, useState } from "react";
import { fetchCandles, fetchMids } from "@/lib/client";
import { useLivePrices } from "@/lib/live";
import type { Candle, Position } from "@/lib/position";
import PositionCard from "../PositionCard";

export default function DemoCard() {
  const { prices } = useLivePrices(["BTC"]);
  const px = prices.BTC ?? null;
  const [entry, setEntry] = useState<{ e: number; ts: number } | null>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  useEffect(() => { if (px && !entry) setEntry({ e: px, ts: Date.now() }); }, [px, entry]);
  // Don't wait on the websocket for the first paint: one REST read seeds the entry.
  useEffect(() => { fetchMids().then((m) => { if (m.BTC) setEntry((e) => e ?? { e: m.BTC, ts: Date.now() }); }).catch(() => {}); }, []);
  useEffect(() => {
    let alive = true;
    const load = () => fetchCandles("BTC", Date.now() - 90 * 60_000, "1m").then((c) => { if (alive) setCandles(c); }).catch(() => {});
    load();
    const id = setInterval(load, 30_000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  if (!entry) return <div className="card" style={{ minHeight: 480, display: "grid", placeItems: "center" }}><span className="muted">Fetching the BTC price…</span></div>;
  const r = (n: number) => +n.toFixed(2);
  const pos: Position = { v: 1, c: "BTC", s: 1, l: 20, m: 100, e: entry.e, t: r(entry.e * 1.05), x: r(entry.e * 0.975), ts: entry.ts, by: "you", src: "web", n: "demo" };
  return <PositionCard position={pos} draft={{ candles, price: px ?? entry.e }} />;
}
