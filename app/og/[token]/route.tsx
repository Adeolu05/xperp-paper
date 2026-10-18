// Static preview image for mobile X and link unfurls. Shows PnL at render time.
import { ImageResponse } from "next/og";
import { getMids } from "@/lib/hl";
import { fmtPct, fmtPrice, liqPrice, pnlPct, sideName } from "@/lib/position";
import { readPosition } from "@/lib/token";

export const runtime = "nodejs";

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = readPosition(token);
  if (!r) return new Response("not found", { status: 404 });
  const p = r.position;
  let price: number | null = null;
  try { price = (await getMids())[p.c] ?? null; } catch {}
  const pct = price ? pnlPct(p, price) : null;
  const up = (pct ?? 0) >= 0;
  const long = p.s === 1;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 56, background: "linear-gradient(180deg,#161a24,#0b0d12)", color: "#e8ebf2", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <span style={{ fontSize: 64, fontWeight: 800, letterSpacing: -2 }}>{p.c}</span>
              <span style={{ fontSize: 26, fontWeight: 700, padding: "6px 14px", borderRadius: 10, background: long ? "rgba(34,197,94,.18)" : "rgba(239,68,68,.18)", color: long ? "#22c55e" : "#ef4444" }}>
                {sideName(p.s).toUpperCase()} {p.l}x
              </span>
            </div>
            <span style={{ fontSize: 24, color: "#8b93a7", marginTop: 6 }}>{p.by ? `@${p.by} · ` : ""}paper position · entry {fmtPrice(p.e)}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 22, color: "#8b93a7" }}>
            <div style={{ width: 14, height: 14, borderRadius: 7, background: "#f5b544" }} />xPerp Paper
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
          <span style={{ fontSize: 150, fontWeight: 800, letterSpacing: -6, lineHeight: 1, color: pct == null ? "#8b93a7" : up ? "#22c55e" : "#ef4444" }}>
            {pct == null ? "LIVE" : fmtPct(pct)}
          </span>
          <span style={{ fontSize: 26, color: "#8b93a7", marginTop: 8 }}>{price ? `mark ${fmtPrice(price)} · ` : ""}return on margin, live in the link</span>
        </div>

        <div style={{ display: "flex", gap: 20 }}>
          {[["Target", p.t ? fmtPrice(p.t) : "none", "#22c55e"], ["Stop", p.x ? fmtPrice(p.x) : "none", "#ef4444"], ["Liquidation", fmtPrice(liqPrice(p)), "#8b93a7"]].map(([k, v, c]) => (
            <div key={k} style={{ display: "flex", flexDirection: "column", background: "#11141c", borderRadius: 16, padding: "18px 24px", flex: 1 }}>
              <span style={{ fontSize: 20, color: "#8b93a7", letterSpacing: 2 }}>{(k as string).toUpperCase()}</span>
              <span style={{ fontSize: 40, fontWeight: 700, color: c as string }}>{v}</span>
            </div>
          ))}
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "cache-control": "public, max-age=30, s-maxage=30" } },
  );
}
