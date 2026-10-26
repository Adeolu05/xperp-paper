"use client";
// Price + PnL chart drawn on canvas. No library.
// Left axis: price. Right axis: return on margin (%) for the given side/leverage/entry.
// Area between price and entry is green when in profit, red when not.
import { useEffect, useRef } from "react";
import type { Candle, Side } from "@/lib/position";
import { fmtPrice, pnlPct } from "@/lib/position";

export interface Levels { entry: number; tp: number | null; sl: number | null; liq: number }

interface Props {
  candles: Candle[];
  live?: number | null;
  levels: Levels;
  side: Side;
  leverage: number;
  openTs?: number; // draws a marker where the position opened
  br?: number; // the call's borrow rate: with openTs, picks the fee rules the return axis is read with
  exit?: { price: number; time: number } | null;
  height?: number; // omit to fill the parent (parent needs a real height)
  mode?: "line" | "candles"; // candles for the trading terminal, line for compact cards
  zoom?: boolean; // fit the range to the price action only; far levels are pinned to the edges
  fill?: boolean; // shade profit/loss against entry (off when there's no position yet)
  minimal?: boolean; // embed: no axes or clock, just price action and level tags
}

/** Short axis label: 86,471 / 2,412.1 / 0.0795 */
function axisPrice(p: number): string {
  if (p >= 10_000) return p.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (p >= 100) return p.toLocaleString("en-US", { maximumFractionDigits: 1 });
  return fmtPrice(p);
}

function cssVarOf(el: Element, name: string, fallback: string) {
  if (typeof window === "undefined") return fallback;
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}

export default function PriceChart({ candles, live, levels, side, leverage, openTs, br, exit, height, mode = "line", zoom = false, fill = true, minimal = false }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const draw = () => {
      const W = cv.clientWidth, H = cv.clientHeight || height || 160;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = W * dpr; cv.height = H * dpr;
      const g = cv.getContext("2d");
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);

      const cssVar = (n: string, f: string) => cssVarOf(cv, n, f);
      const up = cssVar("--up", "#22c55e"), down = cssVar("--down", "#ef4444"), muted = cssVar("--muted", "#8b93a7");
      const fg = cssVar("--chart-fg", cssVar("--fg", "#e8ebf2")), line = cssVar("--grid", "#1a221f"), accent = cssVar("--accent", "#2ef2a2");
      const mono = `11px ${cssVar("--font-mono", "ui-monospace, monospace")}`;

      // Series: candle closes, then the live price as the last point.
      const pts: { t: number; p: number }[] = candles.map((c) => ({ t: c.t, p: c.c }));
      if (live != null && live > 0) pts.push({ t: Date.now(), p: live });
      if (exit) pts.push({ t: exit.time, p: exit.price });
      if (pts.length < 2) {
        g.fillStyle = muted; g.font = mono; g.fillText("waiting for data…", 8, 16);
        return;
      }

      const padL = minimal ? 6 : 58, padR = minimal ? 6 : 50, padT = minimal ? 8 : 10, padB = minimal ? 6 : 20;
      const x0 = padL, x1 = W - padR, y0 = padT, y1 = H - padB;
      const t0 = pts[0].t, t1 = pts[pts.length - 1].t || t0 + 1;

      // Price range covers data + all levels, with breathing room.
      const lv = [levels.entry, levels.liq, levels.tp, levels.sl].filter((v): v is number => v != null && v > 0);
      const dataVals = mode === "candles" ? [...candles.flatMap((c) => [c.h, c.l]), ...pts.map((d) => d.p)] : pts.map((d) => d.p);
      const dLo = Math.min(...dataVals), dHi = Math.max(...dataVals);
      const dR = Math.max(dHi - dLo, levels.entry * 0.002);
      let lo: number, hi: number;
      if (zoom) {
        // Zoomed: price action fills the box; include the entry if it's close.
        lo = dLo; hi = dHi;
        if (Math.abs(levels.entry - (dLo + dHi) / 2) < dR * 1.5) { lo = Math.min(lo, levels.entry); hi = Math.max(hi, levels.entry); }
      } else {
        lo = Math.min(...dataVals, ...lv); hi = Math.max(...dataVals, ...lv);
        // Don't let a far-away level flatten the price action completely: cap the range at ±4× the data range.
        lo = Math.max(lo, dLo - dR * 4); hi = Math.min(hi, dHi + dR * 4);
      }
      const pad = (hi - lo) * (zoom ? 0.14 : 0.08); lo -= pad; hi += pad;

      const X = (t: number) => x0 + ((t - t0) / (t1 - t0)) * (x1 - x0);
      const Y = (p: number) => y1 - ((p - lo) / (hi - lo)) * (y1 - y0);
      const pnl = (p: number) => pnlPct({ s: side, e: levels.entry, l: leverage, ts: openTs, br }, p, Date.now());

      // Grid + left axis (price)
      g.font = mono; g.textBaseline = "middle";
      const ticks = 4;
      for (let i = 0; i <= ticks; i++) {
        const p = lo + ((hi - lo) * i) / ticks, y = Y(p);
        g.strokeStyle = line; g.lineWidth = 1; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
        if (minimal) continue;
        g.fillStyle = muted; g.textAlign = "right"; g.fillText(axisPrice(p), x0 - 6, y);
        // right axis: PnL% at this price
        // Rounded first, so a tick just under entry (fees put it a hair below zero) reads 0%, not -0%.
        const r = Math.round(Math.max(-100, pnl(p)));
        g.fillStyle = r >= 0 ? up : down; g.textAlign = "left";
        g.fillText(`${r > 0 ? "+" : ""}${r}%`, x1 + 6, y);
      }

      // Fill vs entry
      const yE = Y(levels.entry);
      const path = () => { g.beginPath(); g.moveTo(X(pts[0].t), Y(pts[0].p)); for (const d of pts) g.lineTo(X(d.t), Y(d.p)); };
      if (fill) {
      g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, Math.max(0, yE - y0)); g.clip();
      path(); g.lineTo(X(t1), yE); g.lineTo(X(t0), yE); g.closePath();
      g.fillStyle = (side === 1 ? up : down) + (mode === "candles" ? "14" : "33"); g.fill(); g.restore();
      g.save(); g.beginPath(); g.rect(x0, yE, x1 - x0, Math.max(0, y1 - yE)); g.clip();
      path(); g.lineTo(X(t1), yE); g.lineTo(X(t0), yE); g.closePath();
      g.fillStyle = (side === 1 ? down : up) + (mode === "candles" ? "14" : "33"); g.fill(); g.restore();
      }

      // Level lines
      const pinned: { label: string; color: string; above: boolean }[] = [];
      const hline = (p: number | null, color: string, label: string, dash: number[]) => {
        if (p == null) return;
        if (p < lo || p > hi) { pinned.push({ label: `${label} ${axisPrice(p)}`, color, above: p > hi }); return; }
        const y = Y(p);
        g.setLineDash(dash); g.strokeStyle = color; g.lineWidth = 1;
        g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); g.setLineDash([]);
        g.fillStyle = color; g.textAlign = "left"; g.textBaseline = "bottom";
        g.fillText(label, x0 + 4, y - 2); g.textBaseline = "middle";
      };
      hline(levels.tp, up, "TP", [4, 4]);
      hline(levels.sl, down, "SL", [4, 4]);
      hline(levels.liq, down, "LIQ", [2, 3]);
      hline(levels.entry, fg, "Entry", [6, 3]);
      // Levels outside the zoomed range: small pinned tags at the top/bottom edge
      let ta = 0, tb = 0;
      for (const t of pinned) {
        g.font = mono; g.textBaseline = "middle"; g.textAlign = "right";
        const w = g.measureText(t.label).width + 12, y = t.above ? y0 + 9 + ta * 16 : y1 - 9 - tb * 16;
        g.fillStyle = cssVar("--surface", "#0c1210"); g.fillRect(x1 - w, y - 8, w, 16);
        g.strokeStyle = t.color; g.lineWidth = 1; g.strokeRect(x1 - w + 0.5, y - 7.5, w - 1, 15);
        g.fillStyle = t.color; g.fillText(`${t.above ? "▲" : "▼"} ${t.label}`, x1 - 6, y);
        if (t.above) ta++; else tb++;
      }

      if (mode === "candles" && candles.length > 1) {
        // Candlesticks over the fill
        const step = (x1 - x0) / Math.max(1, (t1 - t0) / Math.max(1, candles[1].t - candles[0].t));
        const bw = Math.max(1, Math.min(9, step * 0.7));
        for (const c of candles) {
          const x = X(c.t), col = c.c >= c.o ? up : down;
          g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1;
          g.beginPath(); g.moveTo(x, Y(c.h)); g.lineTo(x, Y(c.l)); g.stroke();
          const top = Y(Math.max(c.o, c.c)), bot = Y(Math.min(c.o, c.c));
          g.fillRect(x - bw / 2, top, bw, Math.max(1, bot - top));
        }
      } else {
        // Price line
        g.strokeStyle = fg; g.lineWidth = 1.6; g.lineJoin = "round"; path(); g.stroke();
      }

      // Open marker
      if (openTs != null && openTs >= t0 && openTs <= t1) {
        const x = X(openTs);
        g.strokeStyle = accent; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke(); g.setLineDash([]);
        g.fillStyle = accent; g.beginPath(); g.arc(x, y1, 3, 0, Math.PI * 2); g.fill();
      }

      // Last point
      const last = pts[pts.length - 1];
      const r = pnl(last.p);
      g.fillStyle = r >= 0 ? up : down;
      g.beginPath(); g.arc(X(last.t), Y(last.p), 3.5, 0, Math.PI * 2); g.fill();
      if (minimal) return;
      g.textAlign = "right"; g.textBaseline = "top";
      g.fillStyle = muted; g.fillText(new Date(last.t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }), x1, y1 + 4);
      g.textAlign = "left"; g.fillText(new Date(t0).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }), x0, y1 + 4);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(cv);
    return () => ro.disconnect();
  }, [candles, live, levels, side, leverage, openTs, br, exit, height, mode, zoom, fill, minimal]);

  // The wrapper's inline-size containment keeps the canvas's pixel width (clientWidth x DPR) from ever
  // counting as a minimum width for the column. Without it, high-DPI phones ratchet the layout wider on every redraw.
  return (
    <div className="chartbox" style={{ contain: "inline-size", minWidth: 0, width: "100%", height: height ?? "100%" }}>
      <canvas ref={ref} className="chart" style={{ width: "100%", height: "100%", display: "block" }} aria-label="Price chart with entry, take profit, stop loss and liquidation levels" />
    </div>
  );
}
