// Preview image for X (mobile + collapsed card), Telegram, Discord, etc.
// 1200×630. X's collapsed card crops this to the CENTRE SQUARE (630×630), so
// everything that matters lives inside that square; the sides carry only branding.
import { ImageResponse } from "next/og";
import { getMids } from "@/lib/hl";
import { fmtPct, fmtPrice, liqPrice, pnlPct, sideName } from "@/lib/position";
import { resolveRef } from "@/lib/resolve";

export const runtime = "nodejs";

const BG = "#0b0d12", PANEL = "#161a24", FG = "#e8ebf2", MUTED = "#8b93a7", UP = "#22c55e", DOWN = "#ef4444", ACCENT = "#f5b544";

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await resolveRef(token);
  if (!r) return new Response("not found", { status: 404 });
  const p = r.position;
  let price: number | null = null;
  try { price = (await getMids())[p.c] ?? null; } catch {}
  const pct = price ? pnlPct(p, price) : null;
  const up = (pct ?? 0) >= 0;
  const long = p.s === 1;
  const tone = pct == null ? MUTED : up ? UP : DOWN;

  const Level = ({ k, v, c }: { k: string; v: string; c: string }) => (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", background: PANEL, borderRadius: 14, padding: "12px 0", flex: 1 }}>
      <span style={{ fontSize: 16, color: MUTED, letterSpacing: 2 }}>{k}</span>
      <span style={{ fontSize: 30, fontWeight: 700, color: c }}>{v}</span>
    </div>
  );

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: `linear-gradient(180deg, ${PANEL}, ${BG})`, color: FG, fontFamily: "sans-serif", position: "relative" }}>
        {/* Side bands: branding only, safe to crop */}
        <div style={{ position: "absolute", left: 40, top: 40, display: "flex", alignItems: "center", gap: 10, fontSize: 22, color: MUTED }}>
          <div style={{ width: 14, height: 14, borderRadius: 7, background: ACCENT }} /><span>xPerp Paper</span>
        </div>
        <div style={{ position: "absolute", right: 40, bottom: 40, fontSize: 20, color: MUTED }}>paper position · live PnL in the link</div>
        <div style={{ position: "absolute", left: 40, bottom: 40, fontSize: 20, color: MUTED }}>{`${new Date(p.ts).toISOString().slice(0, 16).replace("T", " ")} UTC`}</div>

        {/* Centre square: 630 wide, everything important */}
        <div style={{ position: "absolute", left: 285, top: 0, width: 630, height: 630, display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", padding: "0 28px", gap: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <span style={{ fontSize: 64, fontWeight: 800, letterSpacing: -2 }}>{p.c}</span>
            <span style={{ fontSize: 26, fontWeight: 700, padding: "6px 14px", borderRadius: 10, background: long ? "rgba(34,197,94,.18)" : "rgba(239,68,68,.18)", color: long ? UP : DOWN }}>
              {`${sideName(p.s).toUpperCase()} ${p.l}x`}
            </span>
          </div>
          <span style={{ fontSize: 22, color: MUTED }}>{`${p.by ? `@${p.by} · ` : ""}entry ${fmtPrice(p.e)}`}</span>

          <span style={{ fontSize: 132, fontWeight: 800, letterSpacing: -5, lineHeight: 1, color: tone }}>
            {pct == null ? "LIVE" : fmtPct(pct)}
          </span>
          <span style={{ fontSize: 22, color: MUTED }}>{`${price ? `mark ${fmtPrice(price)} · ` : ""}return on margin`}</span>

          <div style={{ display: "flex", gap: 12, width: "100%" }}>
            <Level k="TARGET" v={p.t ? fmtPrice(p.t) : "none"} c={UP} />
            <Level k="STOP" v={p.x ? fmtPrice(p.x) : "none"} c={DOWN} />
            <Level k="LIQ" v={fmtPrice(liqPrice(p))} c={MUTED} />
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "cache-control": "public, max-age=30, s-maxage=30" } },
  );
}
