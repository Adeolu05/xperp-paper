// Share image for the site itself (home, trade, leaders): what xperp is, in one frame.
// The landing's black field; the card sits on it in the live card's colours.
import { ImageResponse } from "next/og";
import { SOURCE_NAME as SRC } from "@/lib/prices";
import { BG, BODY, DOWN, FG, HEAD, LINE, LINE2, MUTED, SURF, UP, UP_INK, markSrc, ogFonts, read } from "@/lib/og";

export const runtime = "nodejs";

const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";

export async function GET() {
  const fonts = ogFonts();
  const btc = read("public", "coins", "BTC.svg");
  const logo = btc ? `data:image/svg+xml;base64,${btc.toString("base64")}` : null;
  const mark = markSrc();

  // A small illustrative price path for the card, rising through the entry line.
  const pts = [62, 70, 66, 74, 71, 80, 77, 86, 92, 88, 97, 104, 101, 112, 118, 115, 124];
  const W = 364, H = 150, lo = 55, hi = 130;
  const X = (i: number) => (i / (pts.length - 1)) * W;
  const Y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  const line = pts.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  const yE = Y(70);
  const area = `0,${yE} ${line} ${W},${yE}`;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: BG, color: FG, fontFamily: BODY, padding: "56px 64px" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 600 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {mark ? <img src={mark} width={52} height={52} style={{ borderRadius: 14 }} alt="" /> : null}
            <span style={{ fontFamily: HEAD, fontSize: 42, fontWeight: 800, letterSpacing: -1.5 }}>xperp</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
            <span style={{ fontFamily: HEAD, fontSize: 76, fontWeight: 800, letterSpacing: -3, lineHeight: 0.98 }}>Tweet your conviction. Let everyone watch it play out.</span>
            <span style={{ fontSize: 26, color: MUTED, lineHeight: 1.35 }}>{`Perp calls at live ${SRC} prices, with a card that stays live inside X.`}</span>
          </div>
          <div style={{ display: "flex", alignSelf: "flex-start", padding: "14px 20px", borderRadius: 12, background: SURF, border: `1px solid ${LINE}`, fontSize: 26, fontWeight: 600 }}>
            {`@${BOT} long BTC 20x tp 90k sl 75k`}
          </div>
        </div>

        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "flex-end" }}>
          <div style={{ width: 440, display: "flex", flexDirection: "column", gap: 16, padding: "24px 22px", borderRadius: 18, background: SURF, border: `1px solid ${LINE2}` }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 52, height: 52, borderRadius: 26, background: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  {logo ? <img src={logo} width={46} height={46} alt="" /> : <span style={{ fontFamily: HEAD, fontSize: 22, fontWeight: 800, color: "#F7931A" }}>B</span>}
                </div>
                <span style={{ fontFamily: HEAD, fontSize: 44, fontWeight: 800, letterSpacing: -1.5 }}>BTC</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 14px", borderRadius: 11, border: `2px solid ${UP}`, color: UP, fontSize: 20, fontWeight: 600 }}><svg width="16" height="14" viewBox="0 0 16 14"><path d="M8 1 L15 13 H1 Z" fill={UP} /></svg><span>Long 20x</span></div>
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: 18, color: MUTED }}>Live PnL</span>
              <span style={{ fontFamily: HEAD, fontSize: 84, fontWeight: 800, letterSpacing: -3, lineHeight: 1, color: UP }}>+18.40%</span>
            </div>
            <div style={{ display: "flex", borderRadius: 12, background: BG, border: `1px solid ${LINE}`, padding: 10 }}>
              <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
                <polygon points={area} fill={UP} fillOpacity="0.14" />
                <line x1="0" y1={yE} x2={W} y2={yE} stroke={FG} strokeDasharray="7 6" strokeWidth="2" />
                <polyline points={line} fill="none" stroke={UP} strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
                <circle cx={X(pts.length - 1)} cy={Y(pts[pts.length - 1])} r="7" fill={UP} />
              </svg>
            </div>
            <div style={{ display: "flex", gap: 12 }}>
              <div style={{ flex: 1, height: 52, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", background: UP, color: UP_INK, fontSize: 21, fontWeight: 600 }}>Tail long</div>
              <div style={{ flex: 1, height: 52, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", border: `2px solid ${DOWN}`, color: DOWN, fontSize: 21, fontWeight: 600 }}>Fade short</div>
            </div>
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, fonts: fonts.length ? fonts : undefined, headers: { "cache-control": "public, max-age=3600, s-maxage=86400" } },
  );
}
