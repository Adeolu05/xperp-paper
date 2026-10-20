// Link preview for X, Telegram, Discord, iMessage. 1200×630, drawn fresh on every crawl.
// Glass design: two dark glass cards on a black stage.
//   • Glow, borders, PnL and chart follow the position's state: green in profit, red in loss.
//   • Side chip and Tail button follow direction: green for long, red for short.
import { ImageResponse } from "next/og";
import fs from "node:fs";
import path from "node:path";
import { getCandles, getMids } from "@/lib/prices";
import { liqPrice, liveOutcome, normalizeTheme, pnlPct, pnlUsd, resolveOutcome, STATUS_LABEL, type Outcome } from "@/lib/position";
import { resolveRef } from "@/lib/resolve";
import { badgeText, brandColor } from "@/lib/coin-icon";
import { asciiChart, asciiField } from "@/lib/ascii";

export const runtime = "nodejs";


const read = (...p: string[]) => { try { return fs.readFileSync(path.join(process.cwd(), ...p)); } catch { return null; } };

function px(n: number): string {
  if (!Number.isFinite(n)) return "-";
  if (n >= 100) return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return n.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}
// Decimals stop mattering past 1,000% (YOLO returns reach five digits) and cost width the card doesn't have.
const pctTxt = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(Math.abs(n) >= 1000 ? 0 : 2)}%`;
/** Rough width of a big number in ems-per-digit, for fitting it: the dot is under half a digit unless the font is monospace. */
const textUnits = (t: string, mono = false) => [...t].reduce((w, ch) => w + (ch === "." && !mono ? 0.45 : 1), 0);
const usdTxt = (n: number) => `${n >= 0 ? "+" : "−"}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;

const Arrow = ({ up, color, size }: { up: boolean; color: string; size: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24">
    {up
      ? <path d="M7 17 L17 7 M9 7 H17 V15" stroke={color} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      : <path d="M7 7 L17 17 M17 9 V17 H9" stroke={color} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
  </svg>
);
const Tri = ({ up, color }: { up: boolean; color: string }) => (
  <svg width="16" height="14" viewBox="0 0 16 14"><path d={up ? "M8 1 L15 13 H1 Z" : "M8 13 L15 1 H1 Z"} fill={color} /></svg>
);

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const themeParam = new URL(req.url).searchParams.get("theme");
  const r = await resolveRef(token);
  if (!r) return new Response("not found", { status: 404 });
  const p = r.position;
  const long = p.s === 1;
  const theme = normalizeTheme(themeParam) ?? normalizeTheme(p.th) ?? normalizeTheme(process.env.NEXT_PUBLIC_CARD_THEME) ?? "dark";

  let price: number | null = null;
  let series: number[] = [];
  let outcome: Outcome = { status: "open" };
  try {
    const [mids, candles] = await Promise.all([getMids([p.c]), getCandles(p.c, Math.min(p.ts, Date.now() - 3_600_000))]);
    price = mids[p.c] ?? null;
    outcome = resolveOutcome(p, candles);
    if (outcome.status === "open" && price) outcome = liveOutcome(p, price);
    const since = candles.filter((c) => c.t >= p.ts - 15 * 60_000);
    series = (since.length >= 6 ? since : candles).map((c) => c.c);
    if (outcome.status === "open" && price) series.push(price);
  } catch {}

  const closed = outcome.status !== "open";
  const ref = closed ? (outcome.exitPrice as number) : price;
  const ret = ref ? pnlPct(p, ref) : 0;
  const ret$ = ref ? pnlUsd(p, ref) : 0;
  const win = ret >= 0;
  const liq = liqPrice(p);
  const result = outcome.status === "open" ? "" : STATUS_LABEL[outcome.status];

  const logoBuf = read("public", "coins", `${p.c.toUpperCase()}.svg`);
  const logoSvg = logoBuf?.toString("utf8") ?? null;
  const logo = logoBuf ? `data:image/svg+xml;base64,${logoBuf.toString("base64")}` : null;
  const fullCoin = !!logoSvg && /viewBox="0 0 32 32"/.test(logoSvg);
  const brand = brandColor(p.c, logoSvg);

  const fonts: { name: string; data: Buffer; weight: 400 | 600 | 800 | 900; style: "normal" }[] = [];
  for (const w of [400, 600, 800, 900] as const) {
    const data = read("assets", "fonts", `archivo-latin-${w}-normal.woff`);
    if (data) fonts.push({ name: "Archivo", data, weight: w, style: "normal" });
  }

  if (theme === "paper") {
    return paperCard({ p, long, closed, ret, ret$, win, price: ref, series, outcome, liq, result, fonts });
  }

  // ── Dark theme: the poster frame. Same hierarchy as the live card: who + what on one line,
  // PnL as the biggest thing, a bare chart, levels, two actions. Graphite chrome; colour = PnL.
  // X's timeline thumbnail crops to the left square, so identity + PnL live in the left 600px.
  const D_BG = "#151618", D_SURF = "#1b1d20", D_LINE = "#2b2f34", D_LINE2 = "#3a3f46", D_FG = "#eef0f2", D_MUTED = "#8d939b";
  const D_UP = "#34c979", D_DOWN = "#ec5a56";
  const flat = !ref || Math.abs(ret) < 0.01;
  const t = flat ? D_FG : win ? D_UP : D_DOWN;   // PnL tone
  const rule = flat ? D_LINE2 : t;               // left rule
  const sd = long ? D_UP : D_DOWN;               // side tone
  const sdInk = long ? "#0a1f12" : "#210a09";
  const age = fmtAge((closed && outcome.exitTime ? outcome.exitTime : Date.now()) - p.ts);

  // Chart geometry
  const CW = 540, CH = 300;
  const vals = series.length >= 2 ? series : [p.e, ref ?? p.e];
  const lo = Math.min(...vals, p.e), hi = Math.max(...vals, p.e);
  const span = hi - lo || p.e * 0.002;
  const X = (i: number) => 4 + (i / (vals.length - 1)) * (CW - 8);
  const Y = (v: number) => 12 + (1 - (v - lo) / span) * (CH - 24);
  const line = vals.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  const yE = Y(p.e);
  const area = `${X(0).toFixed(1)},${yE.toFixed(1)} ${line} ${X(vals.length - 1).toFixed(1)},${yE.toFixed(1)}`;

  const LogoFlat = ({ size }: { size: number }) => (
    <div style={{ width: size, height: size, borderRadius: size / 2, display: "flex", alignItems: "center", justifyContent: "center", background: "#fff", border: `2px solid ${D_LINE2}` }}>
      {logo
        ? <img src={logo} width={Math.round(size * (fullCoin ? 0.86 : 0.66))} height={Math.round(size * (fullCoin ? 0.86 : 0.66))} alt="" />
        : <span style={{ fontSize: Math.round(size * 0.36), fontWeight: 900, color: brand }}>{badgeText(p.c)}</span>}
    </div>
  );
  const Chip = ({ text, color, dashed, fill }: { text: string; color: string; dashed?: boolean; fill?: boolean }) => (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 16px", borderRadius: 999, border: `2px ${dashed ? "dashed" : "solid"} ${color}`, color: fill ? D_BG : color, background: fill ? color : "transparent", fontSize: 21, fontWeight: 700 }}>
      {text}
    </div>
  );
  // Fit the PnL and its arrow to the left column: at this tracking a digit, sign or % is ~0.67em wide and the dot under half that.
  const pnlSize = Math.min(150, Math.floor(760 / textUnits(pctTxt(ret))));

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", fontFamily: "Archivo, sans-serif", color: D_FG, background: D_BG, borderLeft: `14px solid ${rule}` }}>
        {/* Left square: who, what, how it's going */}
        <div style={{ width: 600, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "34px 24px 34px 36px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 26, fontWeight: 900, letterSpacing: -1, marginRight: 8 }}>xPerp</span>
            {p.src === "x" ? <Chip text="on X" color={D_FG} /> : <Chip text="via web" color={D_MUTED} dashed />}
            <Chip text={`${long ? "LONG" : "SHORT"} ${p.l}x`} color={sd} />
          </div>

          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <LogoFlat size={76} />
              <span style={{ fontSize: 84, fontWeight: 900, letterSpacing: -4, lineHeight: 1 }}>{p.c}</span>
            </div>
            <div style={{ display: "flex", gap: 10, fontSize: 24, marginTop: 10, color: D_MUTED }}>
              {p.by ? <span style={{ color: D_FG, fontWeight: 600 }}>{`@${p.by}`}</span> : null}
              <span>{`${p.by ? "· " : ""}entry ${px(p.e)} · ${closed ? "held" : "open"} ${age}`}</span>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 22, color: D_MUTED }}>{closed ? result : "Live PnL"}</span>
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <span style={{ fontSize: pnlSize, fontWeight: 900, letterSpacing: -7, lineHeight: 1, color: t, paddingRight: 24 }}>{pctTxt(ret)}</span>
              {!flat ? <Arrow up={win} color={t} size={44} /> : null}
            </div>
            <span style={{ fontSize: 23, color: D_MUTED, marginTop: 6 }}>{closed ? `${usdTxt(ret$)} · closed at ${px(outcome.exitPrice as number)}` : `${usdTxt(ret$)} on $${p.m} paper${ref ? ` · mark ${px(ref)}` : ""}`}</span>
          </div>
        </div>

        {/* Right: chart, levels, actions */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "34px 36px 34px 10px" }}>
          <div style={{ display: "flex", position: "relative", width: CW, height: CH, borderRadius: 14, border: `1px solid ${D_LINE}`, background: D_SURF, overflow: "hidden" }}>
            <svg width={CW} height={CH} viewBox={`0 0 ${CW} ${CH}`}>
              <polygon points={area} fill={t} fillOpacity="0.09" />
              <line x1="0" y1={yE} x2={CW} y2={yE} stroke={D_FG} strokeDasharray="7 6" strokeWidth="2" />
              <polyline points={line} fill="none" stroke={t} strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
              <circle cx={X(vals.length - 1)} cy={Y(vals[vals.length - 1])} r="8" fill={t} />
            </svg>
            <span style={{ position: "absolute", left: 12, top: Math.min(CH - 30, Math.max(6, yE - 28)), fontSize: 17, color: D_FG, fontWeight: 600 }}>entry</span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 0, fontSize: 22 }}>
            {[["Target", p.t ? px(p.t) : "none", p.t ? D_UP : D_MUTED], ["Stop", p.x ? px(p.x) : "none", p.x ? D_DOWN : D_MUTED], ["Liq", px(liq), D_FG]].map(([k, v, c], i) => (
              <div key={k} style={{ display: "flex", alignItems: "baseline", gap: 10, paddingLeft: i ? 18 : 0, paddingRight: 18, borderLeft: i ? `1px solid ${D_LINE2}` : "none" }}>
                <span style={{ color: D_MUTED, fontSize: 19 }}>{k}</span>
                <span style={{ fontWeight: 700, color: c }}>{v}</span>
              </div>
            ))}
          </div>

          <div style={{ display: "flex", gap: 14 }}>
            {closed ? (
              <div style={{ flex: 1, height: 68, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, fontWeight: 800, color: D_BG, background: D_FG }}><span>See the full call</span></div>
            ) : (
              <div style={{ flex: 1, height: 68, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontSize: 24, fontWeight: 800, color: sdInk, background: sd }}>
                <Arrow up={long} color={sdInk} size={24} /><span>{`Tail ${long ? "long" : "short"}`}</span>
              </div>
            )}
            {closed ? null : (
              <div style={{ flex: 1, height: 68, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, fontWeight: 700, border: `2px solid ${long ? D_DOWN : D_UP}`, color: long ? D_DOWN : D_UP }}>
                <span>{`Fade ${long ? "short" : "long"}`}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, fonts: fonts.length ? fonts : undefined, headers: { "cache-control": "public, max-age=20, s-maxage=20" } },
  );
}

function fmtAge(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d`;
}

// ───────────────────────── Paper theme (papertrade.xyz style) ─────────────────────────
// Cream paper, black ink, everything monospace, an ASCII density field behind, the chart
// itself drawn in ASCII, bracketed [ ACTIONS ]. Green/red only as small ink accents.
const P_BG = "#EFE7D6", P_INK = "#1E1C19", P_INK_2 = "#5C564D", P_FIELD = "#B9B0A0", P_UP = "#117A4B", P_DOWN = "#B5302E";

function paperCard(a: {
  p: { c: string; s: 1 | -1; l: number; m: number; e: number; t: number | null; x: number | null; by?: string; ts: number };
  long: boolean; closed: boolean; ret: number; ret$: number; win: boolean; price: number | null; series: number[];
  outcome: Outcome; liq: number; result: string;
  fonts: { name: string; data: Buffer; weight: 400 | 600 | 800 | 900; style: "normal" }[];
}) {
  const { p, long, closed, ret, ret$, win, price, series, outcome, liq, result } = a;
  const tone = win ? P_UP : P_DOWN;
  const seed = p.ts % 1000;

  // Background field: 118 cols × 34 rows at 10×18px per cell covers 1200×630 with monospace at 16px.
  const field = asciiField(132, 36, seed, 1);
  const vals = series.length >= 2 ? series : [p.e, price ?? p.e];
  const chart = asciiChart(vals, 54, 11, p.e);

  const mono: { name: string; data: Buffer; weight: 400 | 700; style: "normal" }[] = [];
  for (const w of [400, 700] as const) {
    const data = read("assets", "fonts", `jetbrains-mono-latin-${w}-normal.woff`);
    if (data) mono.push({ name: "JetBrains Mono", data, weight: w, style: "normal" });
  }
  const sans = a.fonts.find((f) => f.weight === 800 || f.weight === 900);
  const paperPct = `${ret > 0 ? "+" : ret < 0 ? "-" : ""}${Math.abs(ret).toFixed(Math.abs(ret) >= 1000 ? 0 : 2)}%`;

  const Bracket = ({ label, color, filled }: { label: string; color: string; filled?: boolean }) => (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 60, padding: "0 26px", border: `2px ${filled ? "solid" : "dashed"} ${color}`, background: filled ? color : "rgba(239,231,214,.85)", color: filled ? P_BG : color, fontFamily: "JetBrains Mono", fontSize: 22, fontWeight: 700, letterSpacing: 3 }}>
      <span>{`[ ${label} ]`}</span>
    </div>
  );

  const who = p.by ? `@${p.by}` : "anon";
  const stamp = new Date(p.ts).toISOString().slice(0, 16).replace("T", " ") + " UTC";

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: P_BG, color: P_INK, fontFamily: "JetBrains Mono, monospace", overflow: "hidden" }}>
        {/* ASCII field */}
        <div style={{ position: "absolute", left: -4, top: -2, display: "flex", flexDirection: "column", color: P_FIELD, fontSize: 16, lineHeight: "18px", letterSpacing: 0.4, whiteSpace: "pre" }}>
          {field.map((row, i) => <span key={i}>{row}</span>)}
        </div>

        {/* Left column: wordmark, then a solid paper panel for the details and PnL */}
        <div style={{ position: "absolute", left: 48, top: 40, display: "flex", flexDirection: "column", width: 520 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 18, color: P_INK_2, letterSpacing: 2, padding: "2px 8px", background: "rgba(239,231,214,.9)", alignSelf: "flex-start" }}>
            <span>{`xperp_`}</span><span>{`/`}</span><span>{stamp}</span>
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 18, marginTop: 6, padding: "0 8px", background: "rgba(239,231,214,.9)", alignSelf: "flex-start" }}>
            <span style={{ fontFamily: sans ? "Archivo" : "JetBrains Mono", fontSize: 150, fontWeight: 900, letterSpacing: -9, lineHeight: 0.9 }}>{p.c.toLowerCase()}</span>
            <span style={{ fontSize: 28, fontWeight: 700, color: long ? P_UP : P_DOWN, letterSpacing: 2 }}>{`${long ? "long" : "short"} ${p.l}x`}</span>
          </div>

          {/* Details panel: solid paper, dashed frame, label/value rows */}
          <div style={{ display: "flex", flexDirection: "column", marginTop: 18, border: `2px dashed ${P_INK_2}`, background: P_BG, padding: "14px 18px 16px" }}>
            {[
              ["caller", who],
              ["entry", fmtP(p.e)],
              [closed ? "exit" : "mark", closed ? fmtP(outcome.exitPrice as number) : price ? fmtP(price) : "waiting"],
              ["target", p.t ? fmtP(p.t) : "none"],
              ["stop", p.x ? fmtP(p.x) : "none"],
              ["liq", fmtP(liq)],
            ].map(([k, v]) => (
              <div key={k} style={{ display: "flex", justifyContent: "space-between", fontSize: 23, lineHeight: "34px", color: P_INK }}>
                <span style={{ color: P_INK_2 }}>{k}</span>
                <span style={{ fontWeight: 700 }}>{v}</span>
              </div>
            ))}
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginTop: 10, paddingTop: 12, borderTop: `2px dashed ${P_INK_2}` }}>
              <span style={{ fontFamily: sans ? "Archivo" : "JetBrains Mono", fontSize: Math.min(84, Math.floor(557 / textUnits(paperPct, !sans))), fontWeight: 900, letterSpacing: -4, lineHeight: 1, color: tone }}>{paperPct}</span>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", fontSize: 19, color: P_INK_2, lineHeight: 1.4 }}>
                <span>{closed ? result.toLowerCase() : "live pnl"}</span>
                <span style={{ color: tone, fontWeight: 700 }}>{`${ret$ >= 0 ? "+" : "-"}$${Math.abs(ret$).toFixed(2)}`}</span>
                <span>{`on $${p.m} paper`}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right: ASCII chart in a dashed frame */}
        <div style={{ position: "absolute", right: 48, top: 48, width: 560, display: "flex", flexDirection: "column", border: `2px dashed ${P_INK_2}`, background: "rgba(239,231,214,.88)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "10px 16px", borderBottom: `2px dashed ${P_INK_2}`, fontSize: 17, color: P_INK_2, letterSpacing: 1 }}>
            <span>{`${p.c}/USD - since call`}</span><span>{closed ? "closed" : "live"}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", padding: "14px 16px 10px", color: tone, fontSize: 18, lineHeight: "19px", whiteSpace: "pre", fontWeight: 700 }}>
            {chart.map((row, i) => <span key={i}>{row}</span>)}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "0 16px 12px", fontSize: 15, color: P_INK_2 }}>
            <span>{`----- entry ${fmtP(p.e)}`}</span><span>{`@ now`}</span>
          </div>
        </div>

        {/* Actions */}
        <div style={{ position: "absolute", right: 48, bottom: 44, display: "flex", gap: 16 }}>
          {closed
            ? <Bracket label="SEE THE CALL" color={P_INK} filled />
            : <><Bracket label={`TAIL ${long ? "LONG" : "SHORT"}`} color={long ? P_UP : P_DOWN} filled /><Bracket label={`FADE ${long ? "SHORT" : "LONG"}`} color={long ? P_DOWN : P_UP} /></>}
        </div>
      </div>
    ),
    { width: 1200, height: 630, fonts: [...mono, ...(sans ? [sans] : [])], headers: { "cache-control": "public, max-age=20, s-maxage=20" } },
  );
}

function fmtP(n: number): string {
  if (!Number.isFinite(n)) return "-";
  if (n >= 100) return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return n.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}
