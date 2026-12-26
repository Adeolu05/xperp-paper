// PnL cards: the image the bot attaches when a call settles (target hit, stopped, liquidated, closed).
// Codex-drawn MOONER art for a win, a loss and a liquidation (assets/pnl, made by scripts/pnl-art) sits on
// the right. Ticker, side, leverage, PnL, prices, result, handle and branding are drawn on the left here,
// so one layout fits any trade. Built from plain objects, not JSX, so the node test runner can
// render it too (tests/pnl-card.test.ts).
import { ImageResponse } from "next/og.js"; // the file path, so node resolves it outside Next as well
import type { ReactElement } from "react";
import { badgeText, baseSymbol, brandColor } from "./coin-icon.ts";
import { BG, BODY, DOWN, DOWN_INK, FG, HEAD, LINE, LINE2, MUTED, UP, UP_INK, markSrc, ogFonts, read } from "./og-core.ts";
import { pnlPct, STATUS_LABEL, type Position, type Status } from "./position.ts";

export type Mood = "win" | "loss" | "liq";
/** Pieces of art per mood, assets/pnl/moon-<mood>-<1..n>.jpg: five wins, five losing (three losses, two liquidations). */
export const ART_VARIANTS: Record<Mood, number> = { win: 5, loss: 3, liq: 2 };

/** 3:2, the shape Trojan's cards use and the shape Codex draws landscape art in, so nothing gets cut. */
export const W = 1200, H = 800;
/** The box the art is drawn in; scripts/pnl-art/build.mjs crops to it. */
export const ART_BOX: [number, number] = [560, 728];

const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";
const SITE = (process.env.NEXT_PUBLIC_BASE_URL ?? "https://xperp.app").replace(/^https?:\/\//, "").replace(/\/$/, "");

export interface ClosedCall {
  coin: string;
  side: 1 | -1;
  leverage: number;
  margin: number; // paper USD
  entry: number;
  exit: number;
  status: Exclude<Status, "open">;
  pnlPct: number;
  pnlUsd: number;
  by?: string;
  openedAt: number;
  closedAt: number;
}

/** A settled position as the card shows it. The stored pnlPct wins over a recompute, so the card says what the feed says. */
export function closedCall(p: Position, o: { status: Exclude<Status, "open">; exitPrice: number; exitTime: number; pnlPct?: number | null }): ClosedCall {
  const pct = o.pnlPct ?? pnlPct(p, o.exitPrice, o.exitTime);
  return {
    coin: p.c, side: p.s, leverage: p.l, margin: p.m, entry: p.e, exit: o.exitPrice, status: o.status,
    pnlPct: pct, pnlUsd: (p.m * pct) / 100, by: p.by, openedAt: p.ts, closedAt: o.exitTime,
  };
}

export const moodOf = (c: Pick<ClosedCall, "status" | "pnlPct">): Mood => (c.status === "liq" ? "liq" : c.pnlPct >= 0 ? "win" : "loss");

/** Which art (1-based) a call gets. The same call always gets the same piece, so the bot's image and a re-render match. */
export function artFor(id: string, mood: Mood): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (h % ART_VARIANTS[mood]) + 1;
}

// ── Text ──
export function pctText(c: Pick<ClosedCall, "status" | "pnlPct">): string {
  if (c.status === "liq") return "−100%";
  const n = c.pnlPct;
  // Decimals stop mattering past 1,000% (YOLO returns reach five digits) and cost width the card doesn't have.
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2, maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 })}%`;
}
export const usdText = (n: number) => `${n >= 0 ? "+" : "−"}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
export function priceText(n: number): string {
  if (!Number.isFinite(n)) return "-";
  if (n >= 100) return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return n.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}
export function heldText(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  return h % 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${Math.floor(h / 24)}d`;
}
/** Font size that fits `t` in `width` px: a digit, sign or % is about `em` wide, a dot or comma under half that. */
function fit(t: string, width: number, max: number, em: number, mono = false): number {
  const units = [...t].reduce((w, ch) => w + ((ch === "." || ch === ",") && !mono ? 0.45 : 1), 0);
  return Math.min(max, Math.floor(width / (units * em)));
}

// ── Elements ──
type Node = El | string | null | false | undefined;
interface El { type: string; props: Record<string, unknown> }
type Style = Record<string, string | number>;
const div = (style: Style, ...children: Node[]): El => ({ type: "div", props: { style: { display: "flex", ...style }, children: children.filter((c) => c != null && c !== false) } });
const img = (src: string, w: number, h: number, style: Style = {}): El => ({ type: "img", props: { src, width: w, height: h, style } });
const svg = (w: number, h: number, viewBox: string, ...kids: El[]): El => ({ type: "svg", props: { width: w, height: h, viewBox, children: kids } });
const path = (props: Record<string, string | number>): El => ({ type: "path", props });

const art = new Map<string, string | null>();
function artSrc(mood: Mood, n: number): string | null {
  const k = `moon-${mood}-${Math.min(Math.max(1, n), ART_VARIANTS[mood])}`;
  if (!art.has(k)) { const b = read("assets", "pnl", `${k}.jpg`); art.set(k, b ? `data:image/jpeg;base64,${b.toString("base64")}` : null); }
  return art.get(k)!;
}

function coinLogo(coin: string, size: number): El {
  const buf = read("public", "coins", `${baseSymbol(coin)}.svg`);
  const svgText = buf?.toString("utf8") ?? null;
  const full = !!svgText && /viewBox="0 0 32 32"/.test(svgText);
  const inner = Math.round(size * (full ? 0.86 : 0.66));
  return div(
    { width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center", background: "#fff", flexShrink: 0 },
    buf ? img(`data:image/svg+xml;base64,${buf.toString("base64")}`, inner, inner) : div({ fontFamily: HEAD, fontSize: Math.round(size * 0.36), fontWeight: 800, color: brandColor(coin, svgText) }, badgeText(coin)),
  );
}

const tri = (up: boolean, color: string, size: number) => svg(size, Math.round(size * 0.875), "0 0 16 14", path({ d: up ? "M8 1 L15 13 H1 Z" : "M8 13 L15 1 H1 Z", fill: color }));

function brand(size: number): El {
  const mark = markSrc();
  return div(
    { alignItems: "center", gap: Math.round(size * 0.3) },
    mark ? img(mark, size, size, { borderRadius: Math.round(size * 0.28) }) : null,
    div({ fontFamily: HEAD, fontSize: Math.round(size * 0.85), fontWeight: 800, letterSpacing: -1, color: FG, lineHeight: 1 }, "xperp"),
  );
}

/** What everything on a card is drawn from. */
function view(c: ClosedCall) {
  const long = c.side === 1;
  const mood = moodOf(c);
  const win = mood === "win";
  return {
    long, mood,
    tone: win ? UP : DOWN, ink: win ? UP_INK : DOWN_INK,   // PnL colour, and text on it
    sideTone: long ? UP : DOWN,                              // direction colour
    side: `${long ? "Long" : "Short"} ${c.leverage.toLocaleString("en-US")}x`,
    result: STATUS_LABEL[c.status],
    pct: pctText(c), usd: usdText(c.pnlUsd), paper: `on $${c.margin.toLocaleString("en-US")} paper`,
    entry: priceText(c.entry), exit: priceText(c.exit), held: heldText(c.closedAt - c.openedAt),
    handle: c.by ? `@${c.by.slice(0, 15)}` : null,
    footer: `${SITE} · call @${BOT} on X`,
  };
}

// The result chip: PnL colour, solid. "Closed" at a loss is still red: the colour says how it went.
const resultChip = (v: ReturnType<typeof view>, size: number) =>
  div({ alignItems: "center", padding: `${Math.round(size * 0.36)}px ${Math.round(size * 0.7)}px`, borderRadius: 11, background: v.tone, color: v.ink, fontFamily: BODY, fontSize: size, fontWeight: 600, lineHeight: 1 }, v.result);

const sideChip = (v: ReturnType<typeof view>, size: number) =>
  div({ alignItems: "center", gap: 8, flexShrink: 0, padding: `${Math.round(size * 0.3)}px ${Math.round(size * 0.6)}px`, borderRadius: 11, border: `2px solid ${v.sideTone}`, color: v.sideTone, fontSize: size, fontWeight: 600, lineHeight: 1 }, tri(v.long, v.sideTone, Math.round(size * 0.7)), v.side);

// ── The card: numbers on the left, MOONER framed on the right like the site's cards. ──
function card(c: ClosedCall, n: number): El {
  const v = view(c);
  const src = artSrc(v.mood, n);
  const [aw, ah] = ART_BOX;
  // The three values share one row: 516px less the cell padding. Sub-cent prices run ten digits each.
  const statSize = fit(v.entry + v.exit + v.held, 396, 30, 0.62);
  const stat = (k: string, val: string, first = false) =>
    div({ flexDirection: "column", gap: 6, paddingLeft: first ? 0 : 24, paddingRight: 24, borderLeft: first ? "none" : `1px solid ${LINE2}` },
      div({ fontSize: 20, color: MUTED }, k), div({ fontSize: statSize, fontWeight: 600, color: FG }, val));
  return div(
    { width: "100%", height: "100%", background: BG, color: FG, fontFamily: BODY, position: "relative" },
    div(
      { position: "absolute", left: 56, top: 52, bottom: 48, width: 516, flexDirection: "column", justifyContent: "space-between" },
      div({ alignItems: "center", justifyContent: "space-between" }, brand(40), resultChip(v, 22)),
      div(
        { flexDirection: "column", gap: 16 },
        div({ alignItems: "center", gap: 18 }, coinLogo(c.coin, 68), div({ fontFamily: HEAD, fontSize: fit(c.coin, 430, 92, 0.6), fontWeight: 800, letterSpacing: -3, lineHeight: 1 }, c.coin)),
        div({ alignItems: "center", gap: 14 }, sideChip(v, 24), v.handle ? div({ fontSize: 26, fontWeight: 600 }, v.handle) : null),
      ),
      div(
        { flexDirection: "column" },
        div({ fontFamily: HEAD, fontSize: fit(v.pct, 516, 156, 0.67), fontWeight: 800, letterSpacing: -5, lineHeight: 1, color: v.tone }, v.pct),
        div({ gap: 10, fontSize: 28, marginTop: 10 }, div({ color: v.tone, fontWeight: 600 }, v.usd), div({ color: MUTED }, v.paper)),
      ),
      div({}, stat("Entry", v.entry, true), stat("Exit", v.exit), stat("Held", v.held)),
      div({ fontSize: 20, color: MUTED }, v.footer),
    ),
    div(
      { position: "absolute", left: 604, top: 36, width: aw, height: ah, borderRadius: 18, overflow: "hidden", border: `1px solid ${LINE}`, background: "#000" },
      src ? img(src, aw, ah) : null,
    ),
  );
}

/** The card as an HTTP response (the /pnl route returns this as is). `art` is the 1-based piece, see artFor. */
export function pnlCardResponse(c: ClosedCall, art = 1, headers?: Record<string, string>): ImageResponse {
  const f = ogFonts();
  return new ImageResponse(card(c, art) as unknown as ReactElement, { width: W, height: H, fonts: f.length ? f : undefined, headers });
}

/** The card as PNG bytes. */
export async function renderPnlCard(c: ClosedCall, art = 1): Promise<Buffer> {
  return Buffer.from(await pnlCardResponse(c, art).arrayBuffer());
}
