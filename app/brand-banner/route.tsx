// Header image for @xPerpBot on X (1500x500): the call on the left, the card it turns into on the right.
// X lays the profile photo over the bottom-left corner, so nothing sits below y 320 left of x 420.
import { ImageResponse } from "next/og";
import { BG, BODY, DOWN, FG, HEAD, LINE, LINE2, MUTED, SURF, UP, UP_INK, ogFonts, read } from "@/lib/og";

export const runtime = "nodejs";

const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";

export async function GET() {
  const fonts = ogFonts();
  const btc = read("public", "coins", "BTC.svg");
  const logo = btc ? `data:image/svg+xml;base64,${btc.toString("base64")}` : null;

  // The same illustrative path as the site's share card, rising through the entry line.
  const pts = [62, 70, 66, 74, 71, 80, 77, 86, 92, 88, 97, 104, 101, 112, 118, 115, 124];
  const W = 300, H = 128, lo = 55, hi = 130;
  const X = (i: number) => (i / (pts.length - 1)) * W;
  const Y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  const line = pts.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  const yE = Y(70);
  const area = `0,${yE} ${line} ${W},${yE}`;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", background: BG, color: FG, fontFamily: BODY, padding: "0 72px 0 76px" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 28, width: 600, alignSelf: "flex-start", marginTop: 60 }}>
          <span style={{ fontFamily: HEAD, fontSize: 58, fontWeight: 800, letterSpacing: -2.2, lineHeight: 1 }}>Tweet your conviction. Let everyone watch it play out.</span>
          <div style={{ display: "flex", alignSelf: "flex-start", padding: "13px 20px", borderRadius: 12, background: SURF, border: `1px solid ${LINE}`, fontSize: 25, fontWeight: 600 }}>
            {`@${BOT} long BTC 20x tp 90k sl 75k`}
          </div>
        </div>

        <div style={{ width: 600, display: "flex", flexDirection: "column", gap: 16, padding: "22px 22px", borderRadius: 18, background: SURF, border: `1px solid ${LINE2}` }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ width: 46, height: 46, borderRadius: 23, background: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
                {logo ? <img src={logo} width={40} height={40} alt="" /> : <span style={{ fontFamily: HEAD, fontSize: 20, fontWeight: 800, color: "#F7931A" }}>B</span>}
              </div>
              <span style={{ fontFamily: HEAD, fontSize: 38, fontWeight: 800, letterSpacing: -1.2 }}>BTC</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 13px", borderRadius: 11, border: `2px solid ${UP}`, color: UP, fontSize: 19, fontWeight: 600 }}><svg width="15" height="13" viewBox="0 0 16 14"><path d="M8 1 L15 13 H1 Z" fill={UP} /></svg><span>Long 20x</span></div>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 18 }}>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: 17, color: MUTED }}>Live PnL</span>
              <span style={{ fontFamily: HEAD, fontSize: 64, fontWeight: 800, letterSpacing: -2.5, lineHeight: 1, color: UP }}>+18.40%</span>
            </div>
            <div style={{ display: "flex", borderRadius: 12, background: BG, border: `1px solid ${LINE}`, padding: 8 }}>
              <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
                <polygon points={area} fill={UP} fillOpacity="0.14" />
                <line x1="0" y1={yE} x2={W} y2={yE} stroke={FG} strokeDasharray="7 6" strokeWidth="2" />
                <polyline points={line} fill="none" stroke={UP} strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
                <circle cx={X(pts.length - 1)} cy={Y(pts[pts.length - 1])} r="7" fill={UP} />
              </svg>
            </div>
          </div>
          <div style={{ display: "flex", gap: 12 }}>
            <div style={{ flex: 1, height: 48, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", background: UP, color: UP_INK, fontSize: 20, fontWeight: 600 }}>Tail long</div>
            <div style={{ flex: 1, height: 48, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", border: `2px solid ${DOWN}`, color: DOWN, fontSize: 20, fontWeight: 600 }}>Fade short</div>
          </div>
        </div>
      </div>
    ),
    { width: 1500, height: 500, fonts: fonts.length ? fonts : undefined, headers: { "cache-control": "public, max-age=3600, s-maxage=86400" } },
  );
}
