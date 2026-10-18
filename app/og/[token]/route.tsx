// Preview image for X, Telegram, Discord, etc. 1200×630, regenerated on each crawl.
// Layout (Polymarket-style split): LEFT 630×630 square = side-coloured identity block
// (coin, side, big live PnL) — this is what X shows when the card is collapsed.
// RIGHT = live state: price sparkline since open vs entry, TP/SL, and button-like pills.
import { ImageResponse } from "next/og";
import { getCandles, getMids } from "@/lib/hl";
import { fmtPct, fmtPrice, liqPrice, pnlPct, pnlUsd, sideName } from "@/lib/position";
import { resolveRef } from "@/lib/resolve";
import { badgeColor, badgeText } from "@/lib/coin-icon";
import fs from "node:fs";
import path from "node:path";

/** Coin logo as a data URI, or null (→ lettered badge). Logos are generated into public/coins at build. */
function coinLogo(coin: string): string | null {
  try {
    const svg = fs.readFileSync(path.join(process.cwd(), "public", "coins", `${coin.toUpperCase()}.svg`));
    return `data:image/svg+xml;base64,${svg.toString("base64")}`;
  } catch {
    return null;
  }
}

export const runtime = "nodejs";

const BG = "#0b0d12", PANEL = "#141821", FG = "#eef1f7", MUTED = "#9aa3b8", UP = "#1fc27a", DOWN = "#ef4b55", ACCENT = "#f5b544";

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await resolveRef(token);
  if (!r) return new Response("not found", { status: 404 });
  const p = r.position;

  let price: number | null = null;
  let closes: number[] = [];
  try {
    const [mids, candles] = await Promise.all([getMids(), getCandles(p.c, Math.min(p.ts, Date.now() - 3_600_000))]);
    price = mids[p.c] ?? null;
    closes = candles.map((c) => c.c);
    if (price) closes.push(price);
  } catch {}

  const pct = price ? pnlPct(p, price) : null;
  const usd = price ? pnlUsd(p, price) : null;
  const long = p.s === 1;
  const win = (pct ?? 0) >= 0;
  const sideCol = long ? UP : DOWN;
  const pnlCol = pct == null ? MUTED : win ? UP : DOWN;
  const liq = liqPrice(p);
  const logo = coinLogo(p.c);

  // Logo on a white disc so dark marks stay visible on the green/red block.
  const Logo = ({ size }: { size: number }) => (
    <div style={{ width: size, height: size, borderRadius: size / 2, background: logo ? "#fff" : badgeColor(p.c), display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 6px 24px rgba(0,0,0,.25)" }}>
      {logo
        ? <img src={logo} width={Math.round(size * 0.78)} height={Math.round(size * 0.78)} alt="" />
        : <span style={{ fontSize: Math.round(size * 0.38), fontWeight: 900, color: "#fff" }}>{badgeText(p.c)}</span>}
    </div>
  );

  // Sparkline geometry (right panel): 470×150 box
  const W = 470, H = 150;
  const vals = closes.length >= 2 ? closes : [p.e, price ?? p.e];
  const lo = Math.min(...vals, p.e), hi = Math.max(...vals, p.e);
  const span = hi - lo || p.e * 0.001;
  const X = (i: number) => (i / (vals.length - 1)) * W;
  const Y = (v: number) => H - ((v - lo) / span) * (H - 16) - 8;
  const pts = vals.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  const area = `M0,${Y(vals[0]).toFixed(1)} L${pts.replace(/ /g, " L")} L${W},${H} L0,${H} Z`;
  const yEntry = Y(p.e);

  const Pill = ({ label, value, color, bg }: { label: string; value?: string; color: string; bg: string }) => (
    <div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "center", gap: 10, background: bg, borderRadius: 14, padding: "16px 0", fontSize: 24, fontWeight: 700, color }}>
      <span>{label}</span>{value ? <span style={{ opacity: 0.85 }}>{value}</span> : null}
    </div>
  );

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: BG, color: FG, fontFamily: "sans-serif" }}>
        {/* LEFT square: identity + live PnL. Survives the collapsed-card crop. */}
        <div style={{ width: 630, height: 630, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 44, background: `linear-gradient(160deg, ${sideCol} 0%, ${long ? "#0d7a4a" : "#9a1f28"} 100%)`, color: "#fff" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 22, fontWeight: 700, opacity: 0.9 }}>
              <div style={{ width: 14, height: 14, borderRadius: 7, background: ACCENT }} /><span>xPerp</span>
            </div>
            <div style={{ fontSize: 20, fontWeight: 700, padding: "6px 14px", borderRadius: 999, background: "rgba(0,0,0,.28)" }}>{`${sideName(p.s).toUpperCase()} ${p.l}x`}</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
              <Logo size={108} />
              <span style={{ fontSize: 112, fontWeight: 900, letterSpacing: -6, lineHeight: 1 }}>{p.c}</span>
            </div>
            <span style={{ fontSize: 26, opacity: 0.9, marginTop: 6 }}>{`${p.by ? `@${p.by} · ` : ""}entry ${fmtPrice(p.e)}`}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 24, opacity: 0.85, letterSpacing: 2 }}>LIVE PNL</span>
            <span style={{ fontSize: 120, fontWeight: 900, letterSpacing: -5, lineHeight: 1 }}>{pct == null ? "—" : fmtPct(pct)}</span>
            <span style={{ fontSize: 26, opacity: 0.9 }}>{usd == null ? "paper position" : `${usd >= 0 ? "+" : "-"}$${Math.abs(usd).toFixed(2)} on $${p.m} · paper`}</span>
          </div>
        </div>

        {/* RIGHT: live chart + levels + buttons */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "40px 44px", background: PANEL }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <Logo size={44} />
              <span style={{ fontSize: 34, fontWeight: 800, letterSpacing: -1 }}>{`${p.c} ${sideName(p.s)} ${p.l}x`}</span>
            </div>
            <span style={{ fontSize: 22, color: MUTED }}>{price ? `mark ${fmtPrice(price)} · since open` : "waiting for price"}</span>
          </div>

          <div style={{ display: "flex", position: "relative", width: W, height: H }}>
            <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
              <path d={area} fill={pnlCol} fillOpacity="0.16" />
              <line x1="0" y1={yEntry} x2={W} y2={yEntry} stroke={MUTED} strokeDasharray="6 5" strokeWidth="2" />
              <polyline points={pts} fill="none" stroke={pnlCol} strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
              <circle cx={X(vals.length - 1)} cy={Y(vals[vals.length - 1])} r="7" fill={pnlCol} />
            </svg>
            <div style={{ position: "absolute", left: 0, top: yEntry - 26, fontSize: 16, color: MUTED }}>entry</div>
          </div>

          <div style={{ display: "flex", gap: 18, fontSize: 21 }}>
            <div style={{ display: "flex", flexDirection: "column" }}><span style={{ color: MUTED, fontSize: 15, letterSpacing: 2 }}>TARGET</span><span style={{ color: UP, fontWeight: 700 }}>{p.t ? fmtPrice(p.t) : "none"}</span></div>
            <div style={{ display: "flex", flexDirection: "column" }}><span style={{ color: MUTED, fontSize: 15, letterSpacing: 2 }}>STOP</span><span style={{ color: DOWN, fontWeight: 700 }}>{p.x ? fmtPrice(p.x) : "none"}</span></div>
            <div style={{ display: "flex", flexDirection: "column" }}><span style={{ color: MUTED, fontSize: 15, letterSpacing: 2 }}>LIQ</span><span style={{ color: MUTED, fontWeight: 700 }}>{fmtPrice(liq)}</span></div>
          </div>

          <div style={{ display: "flex", gap: 14 }}>
            <Pill label={`Tail ${sideName(p.s)}`} color="#fff" bg={sideCol} />
            <Pill label="Open live card" color={FG} bg="#242a38" />
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "cache-control": "public, max-age=20, s-maxage=20" } },
  );
}
