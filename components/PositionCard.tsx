"use client";
// Live position card. Used on the full page and inside the X embed.
// Subscribes to Hyperliquid's websocket for the mid price; falls back to polling.
import { useEffect, useMemo, useRef, useState } from "react";
import { HL_WS } from "@/lib/hl";
import { fetchCandles as getCandles, fetchMids as getMids } from "@/lib/client";
import {
  fmtAgo, fmtPct, fmtPrice, fmtUsd, liqPrice, liveOutcome, pnlPct, pnlUsd, resolveOutcome, sideName,
  type Candle, type Outcome, type Position,
} from "@/lib/position";
import PriceChart from "./PriceChart";

export default function PositionCard({ position: p, embed = false, pageUrl }: { position: Position; embed?: boolean; pageUrl?: string }) {
  const [price, setPrice] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<Outcome>({ status: "open" });
  const [now, setNow] = useState(() => Date.now());
  const [conn, setConn] = useState<"live" | "poll" | "off">("off");
  const [candles, setCandles] = useState<Candle[]>([]);
  const checked = useRef(false);

  // 1) History: did TP/SL/liq already hit since the open? Also feeds the chart. Refreshes each minute.
  useEffect(() => {
    let alive = true;
    const load = () => getCandles(p.c, Math.min(p.ts, Date.now() - 3_600_000))
      .then((cs) => { if (!alive) return; setCandles(cs); setOutcome((o) => (o.status === "open" ? resolveOutcome(p, cs) : o)); })
      .catch(() => {})
      .finally(() => { checked.current = true; });
    load();
    const id = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(id); };
  }, [p]);

  // 2) Live price: websocket with polling fallback.
  useEffect(() => {
    let ws: WebSocket | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let closed = false;

    const startPoll = () => {
      if (poll) return;
      setConn("poll");
      const tick = () => getMids().then((m) => { if (m[p.c]) setPrice(m[p.c]); }).catch(() => {});
      tick();
      poll = setInterval(tick, 4000);
    };

    try {
      ws = new WebSocket(HL_WS);
      ws.onopen = () => { ws!.send(JSON.stringify({ method: "subscribe", subscription: { type: "allMids" } })); setConn("live"); };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          const mid = msg?.data?.mids?.[p.c];
          if (mid) setPrice(Number(mid));
        } catch {}
      };
      ws.onerror = () => startPoll();
      ws.onclose = () => { if (!closed) startPoll(); };
    } catch {
      startPoll();
    }
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => { closed = true; ws?.close(); if (poll) clearInterval(poll); clearInterval(clock); };
  }, [p]);

  // 3) If still open and the live price crosses a level, close it immediately.
  useEffect(() => {
    if (price == null || outcome.status !== "open") return;
    const o = liveOutcome(p, price);
    if (o.status !== "open") setOutcome(o);
  }, [price, outcome.status, p]);

  const liq = useMemo(() => liqPrice(p), [p]);
  const closed = outcome.status !== "open";
  const refPrice = closed ? (outcome.exitPrice as number) : price;
  const pct = refPrice != null ? pnlPct(p, refPrice) : null;
  const usd = refPrice != null ? pnlUsd(p, refPrice) : null;
  const tone = pct == null ? "" : pct >= 0 ? "up" : "down";

  // Marker position across SL → entry → TP (or liq / +100% if a level is missing).
  const lo = p.s === 1 ? (p.x ?? liq) : (p.t ?? p.e * (1 - 1 / p.l));
  const hi = p.s === 1 ? (p.t ?? p.e * (1 + 1 / p.l)) : (p.x ?? liq);
  const markerPct = refPrice == null ? 50 : Math.min(100, Math.max(0, ((refPrice - lo) / (hi - lo)) * 100));
  const leftLabel = p.s === 1 ? ["Stop", p.x] : ["Target", p.t];
  const rightLabel = p.s === 1 ? ["Target", p.t] : ["Stop", p.x];

  const statusText = { open: "Open", tp: "Target hit", sl: "Stopped out", liq: "Liquidated" }[outcome.status];
  const elapsed = (closed && outcome.exitTime ? outcome.exitTime : now) - p.ts;

  return (
    <article className={`card${embed ? " embed" : ""}`} aria-live="polite">
      <header className="card-head">
        <div>
          <div className="pair">
            <span className="coin">{p.c}</span>
            <span className={`side ${sideName(p.s)}`}>{sideName(p.s).toUpperCase()} {p.l}x</span>
          </div>
          <div className="by">{p.by ? `@${p.by} · ` : ""}paper · opened {new Date(p.ts).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</div>
        </div>
        <span className={`status ${outcome.status}`}><span className="dot" />{statusText}</span>
      </header>

      <div className="pnl">
        <div className={`big ${tone}`}>{pct == null ? "—" : fmtPct(pct)}</div>
        <div className="sub">
          {usd == null ? "waiting for price" : `${fmtUsd(usd)} on $${p.m.toLocaleString("en-US")} margin`}
          {!closed && price != null && <> · mark <b className={tone}>{fmtPrice(price)}</b></>}
          {closed && <> · exit {fmtPrice(outcome.exitPrice as number)}</>}
        </div>
      </div>

      <div className="chart-row">
        <PriceChart
          candles={candles}
          live={closed ? null : price}
          levels={{ entry: p.e, tp: p.t, sl: p.x, liq }}
          side={p.s}
          leverage={p.l}
          openTs={p.ts}
          exit={closed && outcome.exitPrice && outcome.exitTime ? { price: outcome.exitPrice, time: outcome.exitTime } : null}
          height={embed ? undefined : 200}
        />
      </div>

      <div className="levels">
        <div className="bar"><div className="marker" style={{ left: `${markerPct}%` }} /></div>
        <div className="bar-labels">
          <span>{leftLabel[0]}<b>{leftLabel[1] == null ? "none" : fmtPrice(leftLabel[1] as number)}</b></span>
          <span>Entry<b>{fmtPrice(p.e)}</b></span>
          <span>{rightLabel[0]}<b>{rightLabel[1] == null ? "none" : fmtPrice(rightLabel[1] as number)}</b></span>
        </div>
      </div>

      <div className="stats" hidden={embed}>
        <div className="kv"><div className="k">Liquidation</div><div className="v down">{fmtPrice(liq)}</div></div>
        <div className="kv"><div className="k">Size</div><div className="v">${(p.m * p.l).toLocaleString("en-US")}</div></div>
        <div className="kv"><div className="k">{closed ? "Held" : "Open for"}</div><div className="v">{fmtAgo(elapsed)}</div></div>
        <div className="kv"><div className="k">Feed</div><div className="v">{conn === "live" ? "HL live" : conn === "poll" ? "HL 4s" : "…"}</div></div>
      </div>

      <footer className="card-foot">
        <span>{p.src === "x" && p.ref ? <a href={p.ref} target="_blank" rel="noreferrer">called on X</a> : "paper position · no real money"}</span>
        {embed && pageUrl && <a href={pageUrl} target="_blank" rel="noreferrer">Open ↗</a>}
      </footer>
    </article>
  );
}
