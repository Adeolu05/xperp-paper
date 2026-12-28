// What happened between open and close: the best and worst the call ever stood at, how long it was in
// profit, and how near it got to its target. Pure math over the same 1-minute candles that settle calls.
import { pnlPct, type Candle, type Position, type Status } from "./position.ts";

export interface Mark { pct: number; price: number; t: number }
export interface Autopsy {
  best: Mark;
  worst: Mark;
  green: number | null;    // share of recorded minutes that ended in profit, 0 to 1. Null for calls under a minute.
  toTarget: number | null; // how much of the way from entry to target it got, 0 to 1. Null without a target, or when it hit.
  gaps: number;            // minutes of the call with no recorded price
  minutes: number;         // whole minutes the call ran
}
export interface Settled { status: Exclude<Status, "open">; exitPrice: number; exitTime: number; pnlPct: number }

const MIN = 60_000;
/** Past this share of missing minutes the best and worst could easily be wrong, so nothing is shown. */
const MAX_GAPS = 0.1;

/** Null when the price history for the call is gone or too patchy to say anything true. */
export function autopsy(p: Position, end: Settled, candles: Candle[]): Autopsy | null {
  const long = p.s === 1;
  const mark = (price: number, t: number): Mark => ({ pct: pnlPct(p, price, t), price, t });
  let best = mark(p.e, p.ts);
  let worst = best;
  const see = (m: Mark) => { if (m.pct > best.pct) best = m; if (m.pct < worst.pct) worst = m; };

  // Only whole minutes inside the call count. The minutes it opened and closed in also hold prices from
  // before the entry or after the exit, and a candle can't say which came first.
  const first = Math.ceil(p.ts / MIN) * MIN;
  const minutes = Math.max(0, Math.floor((end.exitTime - first) / MIN));
  let seen = 0, green = 0;
  for (const c of candles) {
    if (c.t < first || c.t + MIN > end.exitTime) continue;
    seen++;
    see(mark(long ? c.h : c.l, c.t));
    see(mark(long ? c.l : c.h, c.t));
    if (pnlPct(p, c.c, c.t) > 0) green++;
  }
  if (minutes > 0 && (minutes - seen) / minutes > MAX_GAPS) return null;
  see({ pct: end.pnlPct, price: end.exitPrice, t: end.exitTime });

  let toTarget: number | null = null;
  if (p.t != null && end.status !== "tp" && p.t !== p.e) toTarget = Math.min(1, Math.max(0, (best.price - p.e) / (p.t - p.e)));
  return { best, worst, green: seen ? green / seen : null, toTarget, gaps: minutes - seen, minutes };
}

/** One line for the result reply, the share text and the page. */
export function autopsyLine(p: Position, a: Autopsy, end: Pick<Settled, "status" | "pnlPct">): string {
  if (end.status === "tp") return a.worst.t <= p.ts ? "Went straight to target." : `Was down ${Math.abs(a.worst.pct).toFixed(1)}% at its worst before it hit.`;
  if (a.best.pct <= 0) return "Never in profit.";
  if (a.best.pct - end.pnlPct < 1) return "Closed at its best point.";
  const near = a.toTarget != null && a.toTarget >= 0.5 ? `, ${Math.min(99, Math.floor(a.toTarget * 100))}% of the way to target` : "";
  return `Peaked at +${a.best.pct.toFixed(1)}%${near}.`;
}
