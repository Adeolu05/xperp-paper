"use client";
// Price + PnL chart drawn on canvas. No library.
// Left axis: price. Right axis: return on margin (%) for the given side/leverage/entry.
// Area between price and entry is green when in profit, red when not.
import { useEffect, useRef } from "react";
import type { Candle, Side } from "@/lib/position";
import { fmtPrice } from "@/lib/position";

export interface Levels { entry: number; tp: number | null; sl: number | null; liq: number }

interface Props {
  candles: Candle[];
  live?: number | null;
  levels: Levels;
  side: Side;
  leverage: number;
  openTs?: number; // draws a marker where the position opened
  exit?: { price: number; time: number } | null;
  height?: number; // omit to fill the parent (parent needs a real height)
}

/** Short axis label: 86,471 / 2,412.1 / 0.0795 */
function axisPrice(p: number): string {
  if (p >= 10_000) return p.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (p >= 100) return p.toLocaleString("en-US", { maximumFractionDigits: 1 });
  return fmtPrice(p);
}

function cssVar(name: string, fallback: string) {
  if (typeof window === "undefined") return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

export default function PriceChart({ candles, live, levels, side, leverage, openTs, exit, height }: Props) {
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

      const up = cssVar("--up", "#22c55e"), down = cssVar("--down", "#ef4444"), muted = cssVar("--muted", "#8b93a7");
      const fg = cssVar("--fg", "#e8ebf2"), line = cssVar("--line", "#242a38"), accent = cssVar("--accent", "#f5b544");
      const mono = `11px ${cssVar("--font-mono", "ui-monospace, monospace")}`;

      // Series: candle closes, then the live price as the last point.
      const pts: { t: number; p: number }[] = candles.map((c) => ({ t: c.t, p: c.c }));
      if (live != null && live > 0) pts.push({ t: Date.now(), p: live });
      if (exit) pts.push({ t: exit.time, p: exit.price });
      if (pts.length < 2) {
        g.fillStyle = muted; g.font = mono; g.fillText("waiting for data…", 8, 16);
        return;
      }

      const padL = 58, padR = 50, padT = 10, padB = 20;
      const x0 = padL, x1 = W - padR, y0 = padT, y1 = H - padB;
      const t0 = pts[0].t, t1 = pts[pts.length - 1].t || t0 + 1;

      // Price range covers data + all levels, with breathing room.
      const lv = [levels.entry, levels.liq, levels.tp, levels.sl].filter((v): v is number => v != null && v > 0);
      let lo = Math.min(...pts.map((d) => d.p), ...lv), hi = Math.max(...pts.map((d) => d.p), ...lv);
      // Don't let a far-away level flatten the price action completely: cap the range at ±4× the data range.
      const dLo = Math.min(...pts.map((d) => d.p)), dHi = Math.max(...pts.map((d) => d.p));
      const dR = Math.max(dHi - dLo, levels.entry * 0.002);
      lo = Math.max(lo, dLo - dR * 4); hi = Math.min(hi, dHi + dR * 4);
      const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;

      const X = (t: number) => x0 + ((t - t0) / (t1 - t0)) * (x1 - x0);
      const Y = (p: number) => y1 - ((p - lo) / (hi - lo)) * (y1 - y0);
      const pnl = (p: number) => ((side * (p - levels.entry)) / levels.entry) * leverage * 100;

      // Grid + left axis (price)
      g.font = mono; g.textBaseline = "middle";
      const ticks = 4;
      for (let i = 0; i <= ticks; i++) {
        const p = lo + ((hi - lo) * i) / ticks, y = Y(p);
        g.strokeStyle = line; g.lineWidth = 1; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
        g.fillStyle = muted; g.textAlign = "right"; g.fillText(axisPrice(p), x0 - 6, y);
        // right axis: PnL% at this price
        const r = pnl(p);
        g.fillStyle = r >= 0 ? up : down; g.textAlign = "left";
        g.fillText(`${r >= 0 ? "+" : ""}${Math.max(-100, r).toFixed(0)}%`, x1 + 6, y);
      }

      // Fill vs entry
      const yE = Y(levels.entry);
      const path = () => { g.beginPath(); g.moveTo(X(pts[0].t), Y(pts[0].p)); for (const d of pts) g.lineTo(X(d.t), Y(d.p)); };
      g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, Math.max(0, yE - y0)); g.clip();
      path(); g.lineTo(X(t1), yE); g.lineTo(X(t0), yE); g.closePath();
      g.fillStyle = (side === 1 ? up : down) + "33"; g.fill(); g.restore();
      g.save(); g.beginPath(); g.rect(x0, yE, x1 - x0, Math.max(0, y1 - yE)); g.clip();
      path(); g.lineTo(X(t1), yE); g.lineTo(X(t0), yE); g.closePath();
      g.fillStyle = (side === 1 ? down : up) + "33"; g.fill(); g.restore();

      // Level lines
      const hline = (p: number | null, color: string, label: string, dash: number[]) => {
        if (p == null || p < lo || p > hi) return;
        const y = Y(p);
        g.setLineDash(dash); g.strokeStyle = color; g.lineWidth = 1;
        g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); g.setLineDash([]);
        g.fillStyle = color; g.textAlign = "left"; g.textBaseline = "bottom";
        g.fillText(label, x0 + 4, y - 2); g.textBaseline = "middle";
      };
      hline(levels.tp, up, "TP", [4, 4]);
      hline(levels.sl, down, "SL", [4, 4]);
      hline(levels.liq, down, "LIQ", [2, 3]);
      hline(levels.entry, fg, "ENTRY", [6, 3]);

      // Price line
      g.strokeStyle = fg; g.lineWidth = 1.6; g.lineJoin = "round"; path(); g.stroke();

      // Open marker
      if (openTs != null && openTs >= t0 && openTs <= t1) {
        const x = X(openTs);
        g.strokeStyle = accent; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke(); g.setLineDash([]);
        g.fillStyle = accent; g.textAlign = "left"; g.textBaseline = "top"; g.fillText("open", x + 3, y0);
      }

      // Last point
      const last = pts[pts.length - 1];
      const r = pnl(last.p);
      g.fillStyle = r >= 0 ? up : down;
      g.beginPath(); g.arc(X(last.t), Y(last.p), 3.5, 0, Math.PI * 2); g.fill();
      g.textAlign = "right"; g.textBaseline = "top";
      g.fillStyle = muted; g.fillText(new Date(last.t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }), x1, y1 + 4);
      g.textAlign = "left"; g.fillText(new Date(t0).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }), x0, y1 + 4);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(cv);
    return () => ro.disconnect();
  }, [candles, live, levels, side, leverage, openTs, exit, height]);

  return <canvas ref={ref} className="chart" style={{ width: "100%", height: height ?? "100%", display: "block" }} aria-label="Price chart with entry, take profit, stop loss and liquidation levels" />;
}
