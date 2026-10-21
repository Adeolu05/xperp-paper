// Profile preview image: handle, record, and the headline numbers. Black, like the live card.
import { ImageResponse } from "next/og";
import { computeStats, loadCalls } from "@/lib/profile";
import { storeEnabled } from "@/lib/store";
import { SOURCE_NAME as SRC } from "@/lib/prices";
import { BG, BODY, DOWN, FG, HEAD, LINE, LINE2, MUTED, SURF as PANEL, UP, markSrc, ogFonts } from "@/lib/og";

export const runtime = "nodejs";

const pct = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(1)}%`;

export async function GET(_: Request, { params }: { params: Promise<{ handle: string }> }) {
  const handle = (await params).handle.replace(/^@/, "").replace(/[^\w]/g, "").slice(0, 32).toLowerCase();
  const calls = storeEnabled() ? await loadCalls(handle) : [];
  const s = computeStats(handle, calls);
  const fonts = ogFonts();
  const wr = s.winRate;
  const tone = s.avgReturn == null ? MUTED : s.avgReturn >= 0 ? UP : DOWN;
  const mark = markSrc();

  const Stat = ({ k, v, c, sub }: { k: string; v: string; c?: string; sub?: string }) => (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6, padding: "20px 24px", borderRadius: 18, border: `1px solid ${LINE}`, background: PANEL }}>
      <span style={{ fontSize: 20, color: MUTED }}>{k}</span>
      <span style={{ fontFamily: HEAD, fontSize: 56, fontWeight: 800, letterSpacing: -2, lineHeight: 1, color: c ?? FG }}>{v}</span>
      {sub ? <span style={{ fontSize: 18, color: MUTED }}>{sub}</span> : null}
    </div>
  );

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 44, fontFamily: BODY, color: FG, background: BG }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <div style={{ width: 96, height: 96, borderRadius: 48, background: PANEL, border: `2px solid ${LINE2}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: HEAD, fontSize: 40, fontWeight: 800 }}>{handle.slice(0, 2).toUpperCase()}</div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontFamily: HEAD, fontSize: 60, fontWeight: 800, letterSpacing: -2, lineHeight: 1 }}>{`@${handle}`}</span>
              <span style={{ fontSize: 24, color: MUTED, marginTop: 8 }}>{s.calls ? `${s.calls} calls · ${s.wins}W ${s.losses}L · ${s.open} open${s.favouriteCoin ? ` · mostly ${s.favouriteCoin}` : ""}` : "No calls yet"}</span>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, fontFamily: HEAD, fontSize: 30, fontWeight: 800, letterSpacing: -1 }}>{mark ? <img src={mark} width={40} height={40} style={{ borderRadius: 11 }} alt="" /> : null}<span>xperp</span></div>
        </div>

        <div style={{ display: "flex", gap: 16 }}>
          <Stat k="Win rate" v={wr == null ? "-" : `${Math.round(wr * 100)}%`} c={wr == null ? MUTED : wr >= 0.5 ? UP : DOWN} sub="over closed calls" />
          <Stat k="Avg return" v={s.avgReturn == null ? "-" : pct(s.avgReturn)} c={tone} sub="per closed call" />
          <Stat k="Best" v={s.best?.pnlPct == null ? "-" : pct(s.best.pnlPct)} c={UP} sub={s.best ? `${s.best.position.c} ${s.best.position.s === 1 ? "long" : "short"} ${s.best.position.l}x` : undefined} />
          <Stat k="Worst" v={s.worst?.pnlPct == null ? "-" : pct(s.worst.pnlPct)} c={DOWN} sub={s.worst ? `${s.worst.position.c} ${s.worst.position.s === 1 ? "long" : "short"} ${s.worst.position.l}x` : undefined} />
        </div>

        <span style={{ fontSize: 22, color: MUTED }}>{`Every call stamped at the moment it was made, graded on ${SRC} prices.`}</span>
      </div>
    ),
    { width: 1200, height: 630, fonts: fonts.length ? fonts : undefined, headers: { "cache-control": "public, max-age=60, s-maxage=60" } },
  );
}
