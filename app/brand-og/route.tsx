// Share image for the site itself (home, trade, leaders): what xPerp is, in one frame.
import { ImageResponse } from "next/og";
import fs from "node:fs";
import path from "node:path";
import { SOURCE_NAME as SRC } from "@/lib/prices";

export const runtime = "nodejs";

const read = (...p: string[]) => { try { return fs.readFileSync(path.join(process.cwd(), ...p)); } catch { return null; } };

const BG = "#151618", SURF = "#1b1d20", LINE = "#2b2f34", FG = "#eef0f2", MUTED = "#8d939b", UP = "#34c979", DOWN = "#ec5a56";
const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";

export async function GET() {
  const fonts: { name: string; data: Buffer; weight: 400 | 600 | 800 | 900; style: "normal" }[] = [];
  for (const w of [400, 600, 800, 900] as const) {
    const data = read("assets", "fonts", `archivo-latin-${w}-normal.woff`);
    if (data) fonts.push({ name: "Archivo", data, weight: w, style: "normal" });
  }
  const btc = read("public", "coins", "BTC.svg");
  const logo = btc ? `data:image/svg+xml;base64,${btc.toString("base64")}` : null;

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
      <div style={{ width: "100%", height: "100%", display: "flex", background: BG, color: FG, fontFamily: "Archivo, sans-serif", padding: "56px 64px" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 600 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
            <span style={{ fontSize: 40, fontWeight: 900, letterSpacing: -1.5 }}>xPerp</span>
            <span style={{ fontSize: 26, color: MUTED }}>paper</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
            <span style={{ fontSize: 76, fontWeight: 900, letterSpacing: -3.5, lineHeight: 0.98 }}>Call it in a tweet. Let the chart grade you.</span>
            <span style={{ fontSize: 26, color: MUTED, lineHeight: 1.35 }}>{`Paper perps at live ${SRC} prices, with a card that stays live inside X.`}</span>
          </div>
          <div style={{ display: "flex", alignSelf: "flex-start", padding: "14px 20px", borderRadius: 14, background: SURF, border: `1px solid ${LINE}`, fontSize: 26, fontWeight: 600 }}>
            {`@${BOT} long BTC 20x tp 90k sl 75k`}
          </div>
        </div>

        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "flex-end" }}>
          <div style={{ width: 440, display: "flex", flexDirection: "column", gap: 16, padding: "24px 22px", borderRadius: 22, background: SURF, border: `1px solid ${LINE}`, borderLeft: `8px solid ${UP}` }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 52, height: 52, borderRadius: 26, background: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  {logo ? <img src={logo} width={46} height={46} alt="" /> : <span style={{ fontSize: 22, fontWeight: 900, color: "#F7931A" }}>B</span>}
                </div>
                <span style={{ fontSize: 44, fontWeight: 900, letterSpacing: -2 }}>BTC</span>
              </div>
              <div style={{ display: "flex", padding: "6px 14px", borderRadius: 999, border: `2px solid ${UP}`, color: UP, fontSize: 20, fontWeight: 800 }}>LONG 20x</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: 18, color: MUTED }}>Live PnL</span>
              <span style={{ fontSize: 84, fontWeight: 900, letterSpacing: -4, lineHeight: 1, color: UP }}>+18.40%</span>
            </div>
            <div style={{ display: "flex", borderRadius: 14, background: BG, border: `1px solid ${LINE}`, padding: 10 }}>
              <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
                <polygon points={area} fill={UP} fillOpacity="0.1" />
                <line x1="0" y1={yE} x2={W} y2={yE} stroke={FG} strokeDasharray="7 6" strokeWidth="2" />
                <polyline points={line} fill="none" stroke={UP} strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
                <circle cx={X(pts.length - 1)} cy={Y(pts[pts.length - 1])} r="7" fill={UP} />
              </svg>
            </div>
            <div style={{ display: "flex", gap: 12 }}>
              <div style={{ flex: 1, height: 52, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", background: UP, color: "#0a1f12", fontSize: 21, fontWeight: 800 }}>Tail long</div>
              <div style={{ flex: 1, height: 52, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", border: `2px solid ${DOWN}`, color: DOWN, fontSize: 21, fontWeight: 700 }}>Fade short</div>
            </div>
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, fonts: fonts.length ? fonts : undefined, headers: { "cache-control": "public, max-age=3600, s-maxage=86400" } },
  );
}
