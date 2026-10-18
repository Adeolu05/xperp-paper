// Link preview for X, Telegram, Discord, iMessage. 1200×630, drawn fresh on every crawl.
//
// Left 630×630: recognition. The coin's brand colour full-bleed, its logo large, and a
//   dark band with ticker + direction. This square is all X shows when the post is collapsed.
// Right: the call, read like a sentence, one live number, the move since the call,
//   how close it is to stop/target, and two actions (Tail / Fade), like Polymarket's Up/Down.
import { ImageResponse } from "next/og";
import fs from "node:fs";
import path from "node:path";
import { getCandles, getMids } from "@/lib/hl";
import { fmtAgo, liqPrice, liveOutcome, pnlPct, pnlUsd, resolveOutcome, type Outcome } from "@/lib/position";
import { resolveRef } from "@/lib/resolve";
import { badgeText, brandColor, shade } from "@/lib/coin-icon";

export const runtime = "nodejs";

const INK = "#0F1218", MUTED = "#687082", LINE = "#E6E8EE", PAPER = "#FFFFFF";
const UP = "#119A5B", UP_TINT = "#E3F5EB", DOWN = "#DC3E45", DOWN_TINT = "#FBE7E8";

const read = (...p: string[]) => { try { return fs.readFileSync(path.join(process.cwd(), ...p)); } catch { return null; } };
const font = (w: number) => read("assets", "fonts", `archivo-latin-${w}-normal.woff`);

/** Prices as traders write them: 81,560 / 3,412.55 / 0.21418 */
function px(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n >= 10_000) return Math.round(n).toLocaleString("en-US");
  if (n >= 100) return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return n.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}
const pct = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(Math.abs(n) >= 100 ? 0 : 1)}%`;
const usd = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await resolveRef(token);
  if (!r) return new Response("not found", { status: 404 });
  const p = r.position;
  const long = p.s === 1;

  // Live data: mid price + candles since an hour before the call (for context).
  let price: number | null = null;
  let series: number[] = [];
  let outcome: Outcome = { status: "open" };
  try {
    const [mids, candles] = await Promise.all([getMids(), getCandles(p.c, Math.min(p.ts, Date.now() - 3_600_000))]);
    price = mids[p.c] ?? null;
    outcome = resolveOutcome(p, candles);
    if (outcome.status === "open" && price) outcome = liveOutcome(p, price);
    const since = candles.filter((c) => c.t >= p.ts - 15 * 60_000);
    series = (since.length >= 6 ? since : candles).map((c) => c.c);
    if (outcome.status === "open" && price) series.push(price);
  } catch {}

  const closed = outcome.status !== "open";
  const ref = closed ? (outcome.exitPrice as number) : price;
  const ret = ref ? pnlPct(p, ref) : null;
  const ret$ = ref ? pnlUsd(p, ref) : null;
  const win = (ret ?? 0) >= 0;
  const tone = ret == null ? MUTED : win ? UP : DOWN;
  const liq = liqPrice(p);

  // Coin identity
  const logoBuf = read("public", "coins", `${p.c.toUpperCase()}.svg`);
  const logoSvg = logoBuf?.toString("utf8") ?? null;
  const brand = brandColor(p.c, logoSvg);
  const logo = logoBuf ? `data:image/svg+xml;base64,${logoBuf.toString("base64")}` : null;
  // Full coin icons (32×32 with their own disc) fill the white ring; bare marks sit smaller inside it.
  const fullCoin = !!logoSvg && /viewBox="0 0 32 32"/.test(logoSvg);

  // Chart (490×118)
  const CW = 490, CH = 118;
  const vals = series.length >= 2 ? series : [p.e, ref ?? p.e];
  const lo = Math.min(...vals, p.e), hi = Math.max(...vals, p.e);
  const span = hi - lo || p.e * 0.002;
  const X = (i: number) => (i / (vals.length - 1)) * (CW - 10);
  const Y = (v: number) => 8 + (1 - (v - lo) / span) * (CH - 16);
  const line = vals.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  const area = `M${X(0)},${CH} L${line.split(" ").join(" L")} L${X(vals.length - 1)},${CH} Z`;
  const yE = Y(p.e);

  // Stop → target progress. Mirrored for shorts so "toward target" is always rightward.
  const stopLvl = p.x ?? liq, tgtLvl = p.t ?? (long ? p.e * (1 + 1 / p.l) : p.e * (1 - 1 / p.l));
  const prog = ref == null ? 0.5 : Math.min(1, Math.max(0, (ref - stopLvl) / (tgtLvl - stopLvl)));
  const entryProg = Math.min(1, Math.max(0, (p.e - stopLvl) / (tgtLvl - stopLvl)));

  const who = p.by ? `@${p.by}` : "Someone";
  const verb = closed ? (long ? "went long" : "went short") : (long ? "is long" : "is short");
  const result = { tp: "Target hit", sl: "Stopped out", liq: "Liquidated", open: "" }[outcome.status];
  const ageMs = (closed && outcome.exitTime ? outcome.exitTime : Date.now()) - p.ts;
  const when = ageMs < 60_000 ? "just now" : `${fmtAgo(ageMs)} ago`;
  const headline = `${who} ${verb} ${p.c} at ${p.l}x`;
  const headSize = headline.length > 30 ? 28 : headline.length > 26 ? 31 : 34;

  const fonts: { name: string; data: Buffer; weight: 400 | 600 | 800 | 900; style: "normal" }[] = [];
  for (const w of [400, 600, 800, 900] as const) {
    const data = font(w);
    if (data) fonts.push({ name: "Archivo", data, weight: w, style: "normal" });
  }

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", fontFamily: "Archivo, sans-serif", background: PAPER }}>
        {/* ── Left: recognition ── */}
        <div style={{ width: 630, height: 630, display: "flex", flexDirection: "column", position: "relative", background: `linear-gradient(150deg, ${brand} 0%, ${shade(brand, 0.38)} 100%)` }}>
          <div style={{ position: "absolute", top: 34, left: 40, display: "flex", alignItems: "center", gap: 10, color: "rgba(255,255,255,.85)", fontSize: 24, fontWeight: 800 }}>
            <div style={{ width: 14, height: 14, borderRadius: 7, background: "#F5B544" }} />
            <span>xPerp</span>
          </div>
          <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div style={{ width: 290, height: 290, borderRadius: 145, background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 24px 60px rgba(0,0,0,.28)" }}>
              {logo
                ? <img src={logo} width={fullCoin ? 262 : 210} height={fullCoin ? 262 : 210} alt="" />
                : <span style={{ fontSize: 120, fontWeight: 900, color: brand, letterSpacing: -4 }}>{badgeText(p.c)}</span>}
            </div>
          </div>
          <div style={{ height: 112, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 40px", background: "rgba(8,10,14,.42)" }}>
            <span style={{ fontSize: 64, fontWeight: 900, color: "#fff", letterSpacing: -2 }}>{p.c}</span>
            <div style={{ display: "flex", alignItems: "center", padding: "10px 20px", borderRadius: 999, background: long ? UP : DOWN, color: "#fff", fontSize: 30, fontWeight: 800 }}>
              <span>{`${long ? "Long" : "Short"} ${p.l}x`}</span>
            </div>
          </div>
        </div>

        {/* ── Right: the call ── */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "36px 40px 34px", color: INK, justifyContent: "space-between" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: headSize, fontWeight: 800, letterSpacing: -0.8, lineHeight: 1.1 }}>{headline}</span>
            <span style={{ fontSize: 21, color: MUTED }}>{`Entered at ${px(p.e)}, ${when}`}</span>
          </div>

          <div style={{ display: "flex", alignItems: "flex-end", gap: 18 }}>
            <span style={{ fontSize: 92, fontWeight: 900, letterSpacing: -4, lineHeight: 0.9, color: tone }}>{ret == null ? "Live" : pct(ret)}</span>
            <div style={{ display: "flex", flexDirection: "column", paddingBottom: 4 }}>
              <span style={{ fontSize: 22, fontWeight: 800, color: tone }}>{closed ? result : ret$ == null ? "" : usd(ret$)}</span>
              <span style={{ fontSize: 18, color: MUTED }}>{closed ? `closed at ${px(outcome.exitPrice as number)}` : `on $${p.m} paper margin`}</span>
            </div>
          </div>

          <div style={{ display: "flex", position: "relative", width: CW, height: CH }}>
            <svg width={CW} height={CH} viewBox={`0 0 ${CW} ${CH}`}>
              <path d={area} fill={tone} fillOpacity="0.1" />
              <line x1="0" y1={yE} x2={CW} y2={yE} stroke="#B5BAC6" strokeDasharray="5 6" strokeWidth="2" />
              <polyline points={line} fill="none" stroke={tone} strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
              <circle cx={X(vals.length - 1)} cy={Y(vals[vals.length - 1])} r="8" fill={tone} stroke="#fff" strokeWidth="3" />
            </svg>
            <span style={{ position: "absolute", left: 0, top: Math.max(0, yE - 26), fontSize: 15, color: MUTED }}>entry</span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", position: "relative", height: 10, borderRadius: 5, background: LINE }}>
              <div style={{ position: "absolute", left: 0, top: 0, height: 10, width: `${prog * 100}%`, borderRadius: 5, background: tone, opacity: 0.85 }} />
              <div style={{ position: "absolute", left: `${entryProg * 100}%`, top: -5, width: 3, height: 20, background: "#9AA0AD" }} />
              <div style={{ position: "absolute", left: `${prog * 100}%`, top: -7, width: 24, height: 24, marginLeft: -12, borderRadius: 12, background: "#fff", border: `4px solid ${tone}` }} />
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 19 }}>
              <span style={{ color: DOWN, fontWeight: 600 }}>{p.x ? `Stop ${px(p.x)}` : `Liq ${px(liq)}`}</span>
              <span style={{ color: UP, fontWeight: 600 }}>{p.t ? `Target ${px(p.t)}` : "No target"}</span>
            </div>
          </div>

          {closed ? (
            <div style={{ display: "flex", height: 66, borderRadius: 14, background: INK, color: "#fff", alignItems: "center", justifyContent: "center", fontSize: 26, fontWeight: 800 }}>
              <span>See the full call</span>
            </div>
          ) : (
            <div style={{ display: "flex", gap: 14 }}>
              <div style={{ flex: 1, display: "flex", height: 66, borderRadius: 14, background: long ? UP_TINT : DOWN_TINT, color: long ? UP : DOWN, alignItems: "center", justifyContent: "center", fontSize: 26, fontWeight: 800 }}>
                <span>{`Tail ${long ? "long" : "short"}`}</span>
              </div>
              <div style={{ flex: 1, display: "flex", height: 66, borderRadius: 14, background: long ? DOWN_TINT : UP_TINT, color: long ? DOWN : UP, alignItems: "center", justifyContent: "center", fontSize: 26, fontWeight: 800 }}>
                <span>{`Fade ${long ? "short" : "long"}`}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    ),
    { width: 1200, height: 630, fonts: fonts.length ? fonts : undefined, headers: { "cache-control": "public, max-age=20, s-maxage=20" } },
  );
}
