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
  c: string; // coin, e.g. "BTC" (the feed's base symbol; calls from before the switch may say "kPEPE")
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
  tk?: string; // tracked: someone else (this handle) replied "track" under the caller's post, so it opened at that post's time. Never ranks.
  th?: CardTheme; // card theme chosen by the caller
  rx?: string; // signature of the real open on Jupiter this call was made with, checked on-chain before signing
  br?: number; // Jupiter's hourly borrow rate (a fraction of size) when the call opened; calls that carry it pay Jupiter's fees
  n: string; // nonce, makes every link unique
}

// Leverage limits follow Jupiter (docs.jup.ag, read 2026-10-20). SOL, ETH and BTC: Perps from 1x to 250x, and YOLO
// from 500x to 1,000x in steps of 100x. Jupiter's Beta markets (HYPE, JUP, ZEC) stop at 20x. Markets Jupiter doesn't list keep 100x.
export const PERPS_MAX = 250;
export const YOLO_MIN = 500;
export const YOLO_MAX = 1000;
const YOLO_COINS = new Set(["SOL", "ETH", "BTC"]);
const JUP_BETA: Record<string, number> = { HYPE: 20, JUP: 20, ZEC: 20 };
const OTHER_MAX = 100;

export const hasYolo = (coin: string) => YOLO_COINS.has(coin.toUpperCase());
export const maxLeverage = (coin: string) => (hasYolo(coin) ? YOLO_MAX : JUP_BETA[coin.toUpperCase()] ?? OTHER_MAX);
/** 500x and up trades under Jupiter's YOLO rules: bust at one leverage-th, and the YOLO payout curve. */
export const isYolo = (p: Pick<Position, "l">) => p.l >= YOLO_MIN;

/** Every leverage a market allows, for the slider: 1x up to the cap, then YOLO's 500x to 1,000x in steps of 100x. */
export function leverageSteps(coin: string): number[] {
  const top = hasYolo(coin) ? PERPS_MAX : maxLeverage(coin);
  const steps = Array.from({ length: top }, (_, i) => i + 1);
  if (hasYolo(coin)) for (let l = YOLO_MIN; l <= YOLO_MAX; l += 100) steps.push(l);
  return steps;
}

function leverageError(coin: string, l: number): string | null {
  if (!(l >= 1)) return "Leverage must be at least 1x.";
  if (hasYolo(coin)) {
    if (l <= PERPS_MAX || (l >= YOLO_MIN && l <= YOLO_MAX && l % 100 === 0)) return null;
    return `${coin} allows 1x to 250x, or 500x to 1,000x in steps of 100x (Jupiter YOLO).`;
  }
  const max = maxLeverage(coin);
  return l <= max ? null : `${coin} allows 1x to ${max}x.`;
}

// Maintenance margin for the liquidation estimate: Jupiter Perps keeps size/500 plus its 0.06% close fee.
// Positions opened before the switch to Jupiter's rules keep the old 0.5%, so their liquidation price doesn't move.
export const MMR = 1 / 500 + 0.0006;
const MMR_BEFORE_JUP = 0.005;
const JUP_RULES_TS = Date.UTC(2026, 9, 20, 21, 30);
const beforeJup = (p: { ts?: number }) => p.ts != null && p.ts < JUP_RULES_TS;

// Jupiter Perps fees, measured on-chain on 2026-10-25 (99 opens, 101 TP/SL fills) and read from Jupiter's custody accounts.
// Opening and closing each pay 0.06% of size plus a 0.01% price impact fee. The impact fee is linear in size and rounds
// up to 1 bp below $375k (SOL), $1.5M (ETH) and $2.4M (BTC), sizes paper never reaches. The open fee comes out of the
// collateral and leverage is size over what's left, so $100 at 10x is $993.05 of size on $99.30 of collateral.
// Borrow is an hourly rate on the full size, set by the pool's utilization, and each call keeps the rate Jupiter quoted
// when it opened (`br`). Calls without it were opened before these rules and keep their fee-free reading; drafts (no
// open time yet) are priced by these rules.
export const OPEN_FEE = 0.0007;
export const CLOSE_FEE = 0.0007;
const HOUR = 3_600_000;
type Priced = Pick<Position, "s" | "e" | "l"> & { ts?: number; br?: number };
const jupFees = (p: Priced) => !isYolo(p) && (p.br != null || p.ts == null);

/** Size per dollar of margin: under Jupiter's fees the open fee comes out of the margin first. */
export const sizePerMargin = (p: Priced) => (jupFees(p) ? p.l / (1 + p.l * OPEN_FEE) : p.l);

/** Borrow owed at `at`, as a fraction of size. It stops at expiry, when the call settles. */
export function borrowOwed(p: Priced, at: number): number {
  if (!p.br || p.ts == null) return 0;
  return (p.br * Math.max(0, Math.min(at, p.ts + EXPIRY_MS) - p.ts)) / HOUR;
}

/** What the call has paid Jupiter in USD by `at`, closing included. Null for calls that don't pay Jupiter's fees. */
export function feesUsd(p: Priced & Pick<Position, "m">, at: number): { open: number; close: number; borrow: number; total: number } | null {
  if (!jupFees(p)) return null;
  const size = sizePerMargin(p) * p.m;
  const open = size * OPEN_FEE, close = size * CLOSE_FEE, borrow = size * borrowOwed(p, at);
  return { open, close, borrow, total: open + close + borrow };
}

export const sideName = (s: Side) => (s === 1 ? "long" : "short");

/** Liquidation price at time `at`. Under Jupiter's fees it creeps toward the entry as borrow builds up. */
export function liqPrice(p: Priced, at: number): number {
  // YOLO keeps no margin: the bust price sits exactly one leverage-th from entry. Jupiter liquidates when the collateral
  // left after the close fee and the borrow owed is down to size/500.
  const mmr = isYolo(p) ? 0 : jupFees(p) ? 1 / 500 + CLOSE_FEE + borrowOwed(p, at) : beforeJup(p) ? MMR_BEFORE_JUP : MMR;
  return p.s === 1 ? p.e * (1 - 1 / p.l + mmr) : p.e * (1 + 1 / p.l - mmr);
}

// Jupiter YOLO payout (docs.jup.ag/user-docs/labs/yolo/profit-and-fees): a move of 0.2 bp or less pays nothing, past that
// the profit is 0.9 × size × d² / (d + c) less a 2% win fee, and every close pays a fee on size. Losses stay linear.
// The fees are the live ones from yolo-api.jup.ag/markets (winFeePpm 20000, closeFeePpm 20, read 2026-10-21); the docs' 0.001% close fee is older.
const YOLO_DEADBAND = 0.00002;
const YOLO_C = 1_983_979 / 7_259_685_000;
const YOLO_WIN_FEE = 0.02;
const YOLO_CLOSE_FEE = 0.00002;

/** Return on margin in %, if closed at `price` at time `at`, floored at -100 (liquidated). */
export function pnlPct(p: Priced, price: number, at: number): number {
  // Jupiter keeps all the collateral on liquidation. Positions from before the switch keep their old reading.
  if (!beforeJup(p) && p.s * (price - liqPrice(p, at)) <= 0) return -100;
  const move = (p.s * (price - p.e)) / p.e;
  if (jupFees(p)) return Math.max(-100, (move - OPEN_FEE - CLOSE_FEE - borrowOwed(p, at)) * sizePerMargin(p) * 100);
  if (!isYolo(p)) return Math.max(-100, move * p.l * 100);
  const d = move - YOLO_DEADBAND;
  const gain = d > 0 ? ((0.9 * d * d) / (d + YOLO_C)) * (1 - YOLO_WIN_FEE) : Math.min(move, 0);
  return Math.max(-100, (gain - YOLO_CLOSE_FEE) * p.l * 100);
}

/**
 * The price at which the position returns `pct`% on margin, the inverse of pnlPct: "tp 3x" is +200, "sl 50%" is -50.
 * Null when no price gets there (a short can't make more than its leverage times 100%). Open and close fees are in;
 * borrow isn't known until the call closes, so a level hit later pays a little less than `pct`.
 */
export function priceForReturn(p: Priced, pct: number): number | null {
  const r = pct / 100 / sizePerMargin(p);
  let move = r;
  if (jupFees(p)) move = r + OPEN_FEE + CLOSE_FEE;
  if (isYolo(p)) {
    // Add back the close fee, take off the win fee, then solve 0.9·d²/(d + c) = a for d.
    const a = (r + YOLO_CLOSE_FEE) / (0.9 * (1 - YOLO_WIN_FEE));
    move = r > 0 ? (a + Math.sqrt(a * a + 4 * a * YOLO_C)) / 2 + YOLO_DEADBAND : r + YOLO_CLOSE_FEE;
  }
  const price = p.e * (1 + p.s * move);
  return Number.isFinite(price) && price > 0 ? price : null;
}

export function pnlUsd(p: Priced & Pick<Position, "m">, price: number, at: number): number {
  return (p.m * pnlPct(p, price, at)) / 100;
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
  const expiry = p.ts + EXPIRY_MS;
  const long = p.s === 1;
  // Fills happen at the level, or at the candle's open when price had already gapped past it.
  const worse = (level: number, open: number) => (long ? Math.min(level, open) : Math.max(level, open));
  const better = (level: number, open: number) => (long ? Math.max(level, open) : Math.min(level, open));

  for (const c of candles) {
    if (c.t < p.ts) continue; // the candle the call opened in can't be ordered against the entry
    // Nothing hit by the expiry: settle at the open of the first candle past it, before looking at its levels.
    if (c.t >= expiry) return { status: "closed", exitPrice: c.o, exitTime: expiry };
    // Borrow moves liquidation as the call ages. A stop beyond liquidation never fills: liquidation hits first.
    const liq = liqPrice(p, c.t);
    const stopActive = p.x != null && (long ? p.x > liq : p.x < liq);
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

/** A call with levels but no side ("btc will hit 80k"): a target above the price is a long, below is a short. The stop decides when there's no target. */
export function sideFromLevels(tp: number | null, sl: number | null, price: number): Side | null {
  if (!(price > 0)) return null;
  if (tp != null && tp !== price) return tp > price ? 1 : -1;
  if (sl != null && sl !== price) return sl < price ? 1 : -1;
  return null;
}

/** Validate a draft against the current price. Returns hard errors and soft warnings. */
export function checkDraft(d: Draft, price: number) {
  const errors: string[] = [];
  const warnings: string[] = [];
  const levErr = leverageError(d.coin, d.leverage);
  if (levErr) errors.push(levErr);
  if (!(d.margin > 0 && d.margin <= 1_000_000)) errors.push("Margin must be between $0 and $1,000,000.");
  if (!(price > 0)) errors.push(`No live price for ${d.coin}.`);
  if (errors.length) return { errors, warnings };

  const long = d.side === 1;
  if (d.tp != null && (long ? d.tp <= price : d.tp >= price))
    errors.push(`Take profit must be ${long ? "above" : "below"} the entry (${fmtPrice(price)}).`);
  if (d.sl != null && (long ? d.sl >= price : d.sl <= price))
    errors.push(`Stop loss must be ${long ? "below" : "above"} the entry (${fmtPrice(price)}).`);

  // First, so the bot's reply (which shows one warning) carries it.
  if (isYolo({ l: d.leverage })) warnings.push(`YOLO: a ${+(100 / d.leverage).toFixed(3)}% move against you liquidates, and wins pay less than the move.`);
  const liq = liqPrice({ s: d.side, e: price, l: d.leverage }, Date.now());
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
