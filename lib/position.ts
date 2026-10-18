// Shared position model + math. Safe to import on server and client.

export type Side = 1 | -1; // 1 = long, -1 = short
export type CardTheme = "dark" | "paper";
export const THEMES: { id: CardTheme; name: string; blurb: string }[] = [
  { id: "dark", name: "Dark", blurb: "Flat black, live candles" },
  { id: "paper", name: "Paper", blurb: "Cream paper, ASCII chart" },
];
/** Accepts "glass" from links made before the flat redesign. */
export const normalizeTheme = (v: unknown): CardTheme | undefined => (v === "paper" ? "paper" : v === "dark" || v === "glass" ? "dark" : undefined);
export const isTheme = (v: unknown): v is CardTheme => normalizeTheme(v) !== undefined;

export interface Position {
  v: 1;
  c: string; // coin, e.g. "BTC" (Hyperliquid perp symbol)
  s: Side;
  l: number; // leverage
  m: number; // paper margin in USD
  e: number; // entry price (from the price source, Pyth by default, at open time, server-side)
  t: number | null; // take profit
  x: number | null; // stop loss
  ts: number; // open time (ms)
  by?: string; // caller handle, e.g. "coon"
  src: "web" | "x";
  ref?: string; // tweet URL when opened from X
  tl?: string; // id/token of the position this one tails (copy-trade)
  fd?: 1; // set when this position fades (takes the other side of) `tl`
  th?: CardTheme; // card theme chosen by the caller
  n: string; // nonce, makes every link unique
}

// Maintenance margin rate used for the liquidation estimate.
// Real venues vary per market; this is a paper estimate.
export const MMR = 0.005;

export const sideName = (s: Side) => (s === 1 ? "long" : "short");

export function liqPrice(p: Pick<Position, "s" | "e" | "l">): number {
  return p.s === 1 ? p.e * (1 - 1 / p.l + MMR) : p.e * (1 + 1 / p.l - MMR);
}

/** Return on margin in %, floored at -100 (liquidated). */
export function pnlPct(p: Pick<Position, "s" | "e" | "l">, price: number): number {
  return Math.max(-100, ((p.s * (price - p.e)) / p.e) * p.l * 100);
}

export function pnlUsd(p: Pick<Position, "s" | "e" | "l" | "m">, price: number): number {
  return (p.m * pnlPct(p, price)) / 100;
}

export type Status = "open" | "tp" | "sl" | "liq" | "closed";
/** Calls with no target or stop can't run forever: after this they settle at the market. */
export const EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;
/** One vocabulary for every surface. */
export const STATUS_LABEL: Record<Status, string> = { open: "Open", tp: "Target hit", sl: "Stopped", liq: "Liquidated", closed: "Closed" };

export interface Outcome {
  status: Status;
  exitPrice?: number;
  exitTime?: number;
}

export interface Candle {
  t: number; // open time ms
  o: number;
  h: number;
  l: number;
  c: number;
}

/**
 * Walk candles after the open time and find which level was touched first.
 * When a stop and the target sit inside the same candle we assume the stop
 * filled first (conservative, so callers can't farm wins from wicks).
 */
export function resolveOutcome(p: Position, candles: Candle[]): Outcome {
  const liq = liqPrice(p);
  const expiry = p.ts + EXPIRY_MS;
  // A stop beyond liquidation never fills: liquidation hits first.
  const stopActive = p.x != null && (p.s === 1 ? p.x > liq : p.x < liq);
  const long = p.s === 1;
  // Fills happen at the level, or at the candle's open when price had already gapped past it.
  const worse = (level: number, open: number) => (long ? Math.min(level, open) : Math.max(level, open));
  const better = (level: number, open: number) => (long ? Math.max(level, open) : Math.min(level, open));

  for (const c of candles) {
    if (c.t < p.ts) continue; // the candle the call opened in can't be ordered against the entry
    // Nothing hit by the expiry: settle at the open of the first candle past it, before looking at its levels.
    if (c.t >= expiry) return { status: "closed", exitPrice: c.o, exitTime: expiry };
    const hitStop = stopActive && (long ? c.l <= (p.x as number) : c.h >= (p.x as number));
    const hitLiq = long ? c.l <= liq : c.h >= liq;
    const hitTp = p.t != null && (long ? c.h >= p.t : c.l <= p.t);
    if (hitStop) return { status: "sl", exitPrice: worse(p.x as number, c.o), exitTime: c.t };
    if (hitLiq) return { status: "liq", exitPrice: liq, exitTime: c.t };
    if (hitTp) return { status: "tp", exitPrice: better(p.t as number, c.o), exitTime: c.t };
  }
  return { status: "open" };
}

/** Check a single live price against the levels (for instant updates between candle refreshes). */
export function liveOutcome(p: Position, price: number): Outcome {
  return resolveOutcome(p, [{ t: Date.now(), o: price, h: price, l: price, c: price }]);
}

export interface Draft {
  coin: string;
  side: Side;
  leverage: number;
  margin: number;
  tp: number | null;
  sl: number | null;
}

/** Validate a draft against the current price. Returns hard errors and soft warnings. */
export function checkDraft(d: Draft, price: number) {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!(d.leverage >= 1 && d.leverage <= 100)) errors.push("Leverage must be between 1x and 100x.");
  if (!(d.margin > 0 && d.margin <= 1_000_000)) errors.push("Margin must be between $0 and $1,000,000.");
  if (!(price > 0)) errors.push(`No live price for ${d.coin}.`);
  if (errors.length) return { errors, warnings };

  const long = d.side === 1;
  if (d.tp != null && (long ? d.tp <= price : d.tp >= price))
    errors.push(`Take profit must be ${long ? "above" : "below"} the entry (${fmtPrice(price)}).`);
  if (d.sl != null && (long ? d.sl >= price : d.sl <= price))
    errors.push(`Stop loss must be ${long ? "below" : "above"} the entry (${fmtPrice(price)}).`);

  const liq = liqPrice({ s: d.side, e: price, l: d.leverage });
  if (d.sl != null && (long ? d.sl <= liq : d.sl >= liq))
    warnings.push(`Your stop (${fmtPrice(d.sl)}) is past the liquidation price (${fmtPrice(liq)}). You'd be liquidated first.`);
  if (d.sl == null) warnings.push("No stop loss set.");
  return { errors, warnings };
}

export function fmtPrice(n: number): string {
  if (!Number.isFinite(n)) return "-";
  const abs = Math.abs(n);
  const opts: Intl.NumberFormatOptions =
    abs >= 100 ? { maximumFractionDigits: 2, minimumFractionDigits: 2 }
    : abs >= 1 ? { maximumFractionDigits: 4, minimumFractionDigits: 2 }
    : { maximumSignificantDigits: 5 };
  return n.toLocaleString("en-US", opts);
}

export function fmtUsd(n: number): string {
  const sign = n < 0 ? "-" : n > 0 ? "+" : "";
  return `${sign}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
}

export function fmtPct(n: number): string {
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(2)}%`;
}

export function fmtAgo(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
