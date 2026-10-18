// Link preview for X, Telegram, Discord, iMessage. 1200×630, drawn fresh on every crawl.
// Glass design: two dark glass cards on a black stage.
//   • Glow, borders, PnL and chart follow the position's state: green in profit, red in loss.
//   • Side chip and Tail button follow direction: green for long, red for short.
import { ImageResponse } from "next/og";
import fs from "node:fs";
import path from "node:path";
import { getCandles, getMids } from "@/lib/hl";
import { liqPrice, liveOutcome, pnlPct, pnlUsd, resolveOutcome, type Outcome } from "@/lib/position";
import { resolveRef } from "@/lib/resolve";
import { badgeText, brandColor } from "@/lib/coin-icon";
import { asciiChart, asciiField } from "@/lib/ascii";

export const runtime = "nodejs";

const GREEN = "#2EF2A2", GREEN_D = "#0E5C3E", RED = "#FF4D67", RED_D = "#6A1424";
const FG = "#F2F5F3", MUTED = "#8C9893", STAGE = "#050806";

const read = (...p: string[]) => { try { return fs.readFileSync(path.join(process.cwd(), ...p)); } catch { return null; } };

function px(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n >= 100) return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return n.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}
const pctTxt = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(2)}%`;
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
  const theme = themeParam ?? p.th ?? process.env.NEXT_PUBLIC_CARD_THEME ?? "glass";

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
  const ret = ref ? pnlPct(p, ref) : 0;
  const ret$ = ref ? pnlUsd(p, ref) : 0;
  const win = ret >= 0;
  const T = win ? GREEN : RED, TD = win ? GREEN_D : RED_D;          // state tone
  const S = long ? GREEN : RED;                                       // side tone
  const liq = liqPrice(p);
  const result = { tp: "Target hit", sl: "Stopped out", liq: "Liquidated", open: "" }[outcome.status];

  const logoBuf = read("public", "coins", `${p.c.toUpperCase()}.svg`);
  const logoSvg = logoBuf?.toString("utf8") ?? null;
  const logo = logoBuf ? `data:image/svg+xml;base64,${logoBuf.toString("base64")}` : null;
  const fullCoin = !!logoSvg && /viewBox="0 0 32 32"/.test(logoSvg);
  const brand = brandColor(p.c, logoSvg);

  const Logo = ({ size }: { size: number }) => (
    <div style={{ width: size, height: size, borderRadius: size / 2, display: "flex", alignItems: "center", justifyContent: "center", background: "#fff", border: `${Math.round(size * 0.05)}px solid ${T}55`, boxShadow: `0 0 ${Math.round(size * 0.4)}px ${T}55` }}>
      {logo
        ? <img src={logo} width={Math.round(size * (fullCoin ? 0.86 : 0.66))} height={Math.round(size * (fullCoin ? 0.86 : 0.66))} alt="" />
        : <span style={{ fontSize: Math.round(size * 0.36), fontWeight: 900, color: brand }}>{badgeText(p.c)}</span>}
    </div>
  );

  // Chart geometry (right card)
  const CW = 470, CH = 150;
  const vals = series.length >= 2 ? series : [p.e, ref ?? p.e];
  const lo = Math.min(...vals, p.e), hi = Math.max(...vals, p.e);
  const span = hi - lo || p.e * 0.002;
  const X = (i: number) => (i / (vals.length - 1)) * (CW - 8);
  const Y = (v: number) => 10 + (1 - (v - lo) / span) * (CH - 20);
  const line = vals.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  const area = `M${X(0)},${CH} L${line.split(" ").join(" L")} L${X(vals.length - 1)},${CH} Z`;
  const yE = Y(p.e);

  const fonts: { name: string; data: Buffer; weight: 400 | 600 | 800 | 900; style: "normal" }[] = [];
  for (const w of [400, 600, 800, 900] as const) {
    const data = read("assets", "fonts", `archivo-latin-${w}-normal.woff`);
    if (data) fonts.push({ name: "Archivo", data, weight: w, style: "normal" });
  }

  const glass = "linear-gradient(160deg, rgba(255,255,255,.06) 0%, rgba(255,255,255,.015) 100%)";

  if (theme === "paper") {
    return paperCard({ p, long, closed, ret, ret$, win, price: ref, series, outcome, liq, result, fonts });
  }

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", gap: 22, padding: 28, fontFamily: "Archivo, sans-serif", color: FG,
        backgroundColor: STAGE, backgroundImage: `radial-gradient(circle at 18% 40%, ${T}26 0%, transparent 45%), radial-gradient(circle at 85% 90%, ${T}14 0%, transparent 40%)` }}>

        {/* ── Left card: identity + live PnL ── */}
        <div style={{ width: 600, display: "flex", flexDirection: "column", justifyContent: "space-between", position: "relative", padding: "30px 34px 32px", borderRadius: 30,
          border: `2px solid ${T}AA`, boxShadow: `0 0 40px ${T}40, inset 0 0 60px ${T}14`,
          background: `linear-gradient(155deg, ${TD}CC 0%, #07100C 55%, #050806 100%)`, overflow: "hidden" }}>
          {/* Wave glow */}
          <svg width="600" height="230" viewBox="0 0 600 260" style={{ position: "absolute", right: -40, top: 96 }}>
            <defs>
              <linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={T} stopOpacity="0.5" /><stop offset="0.85" stopColor={T} stopOpacity="0" /></linearGradient>
            </defs>
            <path d="M80 220 C 260 220, 340 150, 470 110 S 600 60, 640 40 L640 260 L80 260 Z" fill="url(#w)" fillOpacity="0.4" />
            <path d="M80 220 C 260 220, 340 150, 470 110 S 600 60, 640 40" stroke={T} strokeOpacity="0.55" strokeWidth="2" fill="none" />
          </svg>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 26, fontWeight: 600 }}>
              <div style={{ width: 18, height: 18, borderRadius: 9, background: T, boxShadow: `0 0 14px ${T}` }} />
              <span>xPerp</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 18px", borderRadius: 999, border: `2px solid ${S}AA`, background: `${S}1A`, color: S, fontSize: 24, fontWeight: 800 }}>
              <Tri up={long} color={S} />
              <span>{`${long ? "LONG" : "SHORT"} ${p.l}x`}</span>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
            <Logo size={124} />
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: 104, fontWeight: 900, letterSpacing: -4, lineHeight: 1 }}>{p.c}</span>
              <div style={{ display: "flex", gap: 10, fontSize: 25, marginTop: 6 }}>
                {p.by ? <span style={{ color: T, fontWeight: 600 }}>{`@${p.by}`}</span> : null}
                <span style={{ color: MUTED }}>{`${p.by ? "· " : ""}entry`}</span>
                <span style={{ color: "#D5DCD8" }}>{px(p.e)}</span>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", padding: "22px 30px 24px", borderRadius: 24, border: `1.5px solid ${T}44`,
            backgroundColor: "#0B1310", backgroundImage: "linear-gradient(160deg, rgba(255,255,255,.07), rgba(255,255,255,.02))", boxShadow: `inset 0 0 40px ${T}12` }}>
            <span style={{ fontSize: 22, color: MUTED, letterSpacing: 1 }}>{closed ? result.toUpperCase() : "LIVE PNL"}</span>
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <span style={{ fontSize: pctTxt(ret).length >= 8 ? 80 : pctTxt(ret).length >= 7 ? 90 : 106, fontWeight: 900, letterSpacing: -4, lineHeight: 1.05, color: T }}>{pctTxt(ret)}</span>
              <Arrow up={win} color={T} size={40} />
            </div>
            <span style={{ fontSize: 24, color: MUTED }}>{closed ? `${usdTxt(ret$)} · closed at ${px(outcome.exitPrice as number)}` : `${usdTxt(ret$)} on $${p.m} · paper`}</span>
          </div>
        </div>

        {/* ── Right card: chart, levels, actions ── */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "26px 28px 28px", borderRadius: 30,
          border: "1.5px solid rgba(255,255,255,.10)", background: glass, boxShadow: "0 20px 60px rgba(0,0,0,.5)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <Logo size={56} />
              <div style={{ display: "flex", flexDirection: "column" }}>
                <span style={{ fontSize: 32, fontWeight: 800, letterSpacing: -0.5 }}>{`${p.c} ${long ? "long" : "short"} ${p.l}x`}</span>
                <span style={{ fontSize: 20, color: MUTED }}>{ref ? `mark ${px(ref)} · ${closed ? "at close" : "since open"}` : "since open"}</span>
              </div>
            </div>
            <div style={{ width: 52, height: 52, borderRadius: 14, border: "1.5px solid rgba(255,255,255,.12)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <svg width="22" height="22" viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" stroke="#C9D1CD" strokeWidth="2.4" fill="none" strokeLinecap="round" /></svg>
            </div>
          </div>

          <div style={{ display: "flex", position: "relative", width: CW, height: CH }}>
            <svg width={CW} height={CH} viewBox={`0 0 ${CW} ${CH}`}>
              <defs>
                <linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={T} stopOpacity="0.35" /><stop offset="1" stopColor={T} stopOpacity="0" /></linearGradient>
              </defs>
              <path d={area} fill="url(#a)" />
              <line x1="0" y1={yE} x2={CW} y2={yE} stroke="#9AA6A0" strokeOpacity="0.6" strokeDasharray="6 6" strokeWidth="2" />
              <polyline points={line} fill="none" stroke={T} strokeOpacity="0.35" strokeWidth="10" strokeLinejoin="round" strokeLinecap="round" />
              <polyline points={line} fill="none" stroke={T} strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
              <circle cx={X(vals.length - 1)} cy={Y(vals[vals.length - 1])} r="7" fill={T} />
            </svg>
            <span style={{ position: "absolute", left: 0, top: Math.max(0, yE - 28), fontSize: 18, color: MUTED }}>entry</span>
          </div>

          <div style={{ display: "flex", padding: "16px 22px", borderRadius: 20, border: "1.5px solid rgba(255,255,255,.08)", background: "rgba(255,255,255,.03)" }}>
            {[["TARGET", p.t ? px(p.t) : "none", GREEN], ["STOP", p.x ? px(p.x) : "none", RED], ["LIQ", px(liq), "#D5DCD8"]].map(([k, v, c], i) => (
              <div key={k} style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4, paddingLeft: i ? 20 : 0, borderLeft: i ? "1.5px solid rgba(255,255,255,.08)" : "none" }}>
                <span style={{ fontSize: 17, color: MUTED, letterSpacing: 1 }}>{k}</span>
                <span style={{ fontSize: 25, fontWeight: 600, color: c }}>{v}</span>
              </div>
            ))}
          </div>

          <div style={{ display: "flex", gap: 16 }}>
            {closed ? (
              <div style={{ flex: 1, height: 70, borderRadius: 22, display: "flex", alignItems: "center", justifyContent: "center", gap: 12, fontSize: 25, fontWeight: 800, color: "#04140C",
                background: `linear-gradient(90deg, ${T}, ${T}CC)`, boxShadow: `0 0 30px ${T}55` }}>
                <span>See the full call</span>
              </div>
            ) : (
              <div style={{ flex: 1, height: 70, borderRadius: 22, display: "flex", alignItems: "center", justifyContent: "center", gap: 12, fontSize: 25, fontWeight: 800, color: long ? "#04140C" : "#1A0207",
                background: `linear-gradient(90deg, ${S}, ${S}CC)`, boxShadow: `0 0 30px ${S}55` }}>
                <Arrow up={long} color={long ? "#04140C" : "#1A0207"} size={26} />
                <span>{`Tail ${long ? "long" : "short"}`}</span>
              </div>
            )}
            <div style={{ flex: 1, height: 70, borderRadius: 22, display: "flex", alignItems: "center", justifyContent: "center", gap: 12, fontSize: 23, fontWeight: 600,
              border: "1.5px solid rgba(255,255,255,.12)", background: "rgba(255,255,255,.03)" }}>
              <svg width="22" height="22" viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="3" stroke={FG} strokeWidth="2" fill="none" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" stroke={FG} strokeWidth="2" fill="none" /></svg>
              <span>Open live card</span>
            </div>
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, fonts: fonts.length ? fonts : undefined, headers: { "cache-control": "public, max-age=20, s-maxage=20" } },
  );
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
              <span style={{ fontFamily: sans ? "Archivo" : "JetBrains Mono", fontSize: 84, fontWeight: 900, letterSpacing: -4, lineHeight: 1, color: tone }}>{`${ret > 0 ? "+" : ret < 0 ? "-" : ""}${Math.abs(ret).toFixed(2)}%`}</span>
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
  if (!Number.isFinite(n)) return "—";
  if (n >= 100) return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return n.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}
