"use client";
// Live position card. Used on the full page and inside the X embed.
// Price over Hyperliquid's websocket; 1-minute candles that keep forming from the ticks.
import { useEffect, useMemo, useRef, useState } from "react";
import { HL_WS } from "@/lib/hl";
import { fetchCandles as getCandles, fetchMids as getMids } from "@/lib/client";
import {
  fmtAgo, fmtPct, fmtPrice, fmtUsd, liqPrice, liveOutcome, pnlPct, pnlUsd, resolveOutcome, sideName,
  type Candle, type Outcome, type Position,
} from "@/lib/position";
import PriceChart from "./PriceChart";
import CoinIcon from "./CoinIcon";

const MIN = 60_000;
const EMBED_BARS = 45; // ~45 minutes of 1m candles inside the X card

export default function PositionCard({ position: p, embed = false, pageUrl, shareRef }: { position: Position; embed?: boolean; pageUrl?: string; shareRef?: string }) {
  const [price, setPrice] = useState<number | null>(null);
  const [flash, setFlash] = useState<"up" | "down" | "">("");
  const [outcome, setOutcome] = useState<Outcome>({ status: "open" });
  const [now, setNow] = useState(() => Date.now());
  const [conn, setConn] = useState<"live" | "poll" | "off">("off");
  const [candles, setCandles] = useState<Candle[]>([]);
  const lastPrice = useRef<number | null>(null);

  // 1) History: outcome since open + chart seed. Full history for the outcome check,
  //    1m candles for the chart (last ~45 bars in the embed, since-open-with-context on the page).
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const [hist, bars] = await Promise.all([
          getCandles(p.c, p.ts),
          getCandles(p.c, embed ? Date.now() - EMBED_BARS * MIN : Math.min(p.ts, Date.now() - 60 * MIN), embed ? "1m" : undefined),
        ]);
        if (!alive) return;
        setOutcome((o) => (o.status === "open" ? resolveOutcome(p, hist) : o));
        setCandles(bars);
      } catch {}
    };
    load();
    const id = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(id); };
  }, [p, embed]);

  // 2) Live price: websocket, polling fallback. Each tick also shapes the forming candle.
  useEffect(() => {
    let ws: WebSocket | null = null, poll: ReturnType<typeof setInterval> | null = null, closed = false;
    const onTick = (px: number) => {
      const prev = lastPrice.current;
      lastPrice.current = px;
      setPrice(px);
      if (prev != null && px !== prev) { setFlash(px > prev ? "up" : "down"); setTimeout(() => setFlash(""), 350); }
      setCandles((cs) => {
        if (!cs.length) return cs;
        const step = cs.length > 1 ? cs[1].t - cs[0].t : MIN;
        const last = cs[cs.length - 1];
        const bucket = Math.floor(Date.now() / step) * step;
        if (bucket > last.t) {
          const next = [...cs, { t: bucket, o: last.c, h: Math.max(last.c, px), l: Math.min(last.c, px), c: px }];
          return embed ? next.slice(-EMBED_BARS) : next;
        }
        const upd = { ...last, c: px, h: Math.max(last.h, px), l: Math.min(last.l, px) };
        return [...cs.slice(0, -1), upd];
      });
    };
    const startPoll = () => {
      if (poll) return;
      setConn("poll");
      const tick = () => getMids().then((m) => { if (m[p.c]) onTick(m[p.c]); }).catch(() => {});
      tick(); poll = setInterval(tick, 3000);
    };
    try {
      ws = new WebSocket(HL_WS);
      ws.onopen = () => { ws!.send(JSON.stringify({ method: "subscribe", subscription: { type: "allMids" } })); setConn("live"); };
      ws.onmessage = (ev) => { try { const mid = JSON.parse(ev.data)?.data?.mids?.[p.c]; if (mid) onTick(Number(mid)); } catch {} };
      ws.onerror = () => startPoll();
      ws.onclose = () => { if (!closed) startPoll(); };
    } catch { startPoll(); }
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => { closed = true; ws?.close(); if (poll) clearInterval(poll); clearInterval(clock); };
  }, [p, embed]);

  // 3) Still open and the live price crosses a level → close immediately.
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

  const lo = p.s === 1 ? (p.x ?? liq) : (p.t ?? p.e * (1 - 1 / p.l));
  const hi = p.s === 1 ? (p.t ?? p.e * (1 + 1 / p.l)) : (p.x ?? liq);
  const markerPct = refPrice == null ? 50 : Math.min(100, Math.max(0, ((refPrice - lo) / (hi - lo)) * 100));
  const leftLabel = p.s === 1 ? ["Stop", p.x] : ["Target", p.t];
  const rightLabel = p.s === 1 ? ["Target", p.t] : ["Stop", p.x];
  const statusText = { open: "Open", tp: "Target hit", sl: "Stopped out", liq: "Liquidated" }[outcome.status];
  const elapsed = (closed && outcome.exitTime ? outcome.exitTime : now) - p.ts;
  const tailHref = `/?tail=${encodeURIComponent(shareRef ?? "")}`;
  const fadeHref = `/?fade=${encodeURIComponent(shareRef ?? "")}`;
  const other = sideName(p.s === 1 ? -1 : 1);

  return (
    <article className={`card${embed ? " embed" : ""}`} aria-live="polite">
      <header className="card-head">
        <div>
          <div className="pair">
            <CoinIcon coin={p.c} size={embed ? 24 : 30} />
            <span className="coin">{p.c}</span>
            <span className={`side ${sideName(p.s)}`}>{sideName(p.s).toUpperCase()} {p.l}x</span>
            {p.tl && <span className="tailtag">{p.fd ? "fade" : "tail"}</span>}
          </div>
          <div className="by">{p.by ? `@${p.by} · ` : ""}paper · {new Date(p.ts).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</div>
        </div>
        <span className={`status ${outcome.status}`}><span className="dot" />{statusText}</span>
      </header>

      <div className="pnl">
        <div className={`big ${tone}`}>{pct == null ? "—" : fmtPct(pct)}</div>
        <div className="sub">
          {usd == null ? "waiting for price" : `${fmtUsd(usd)} on $${p.m.toLocaleString("en-US")}`}
          {!closed && price != null && <> · <b className={`mark ${tone} ${flash ? `flash-${flash}` : ""}`}>{fmtPrice(price)}</b></>}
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
          height={embed ? undefined : 240}
          mode="candles"
          zoom={embed}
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
        <div className="kv"><div className="k">Feed</div><div className="v">{conn === "live" ? "HL live" : conn === "poll" ? "HL 3s" : "…"}</div></div>
      </div>

      <footer className="card-foot">
        <span>{p.src === "x" && p.ref ? <a href={p.ref} target="_blank" rel="noreferrer">called on X</a> : "paper · no real money"}</span>
        <span className="foot-actions">
          {embed && pageUrl && <a className="linkbtn" href={pageUrl} target="_blank" rel="noreferrer">Open ↗</a>}
          {shareRef && !closed && <a className={`tailbtn ${sideName(p.s)}`} href={tailHref} target={embed ? "_blank" : undefined} rel="noreferrer">Tail {sideName(p.s)}</a>}
          {shareRef && !closed && <a className={`tailbtn fade ${other}`} href={fadeHref} target={embed ? "_blank" : undefined} rel="noreferrer">Fade {other}</a>}
        </span>
      </footer>
    </article>
  );
}
