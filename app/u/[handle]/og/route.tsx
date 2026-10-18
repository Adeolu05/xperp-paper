// Profile preview image: handle, record, and the headline numbers. Flat dark.
import { ImageResponse } from "next/og";
import fs from "node:fs";
import path from "node:path";
import { computeStats, loadCalls } from "@/lib/profile";
import { storeEnabled } from "@/lib/store";
import { SOURCE_NAME as SRC } from "@/lib/prices";

export const runtime = "nodejs";

const BG = "#0b0d0f", PANEL = "#121518", LINE = "#272c31", FG = "#f2f4f5", MUTED = "#8a939b", UP = "#22c55e", DOWN = "#ef4444";
const read = (...p: string[]) => { try { return fs.readFileSync(path.join(process.cwd(), ...p)); } catch { return null; } };
const pct = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(1)}%`;

export async function GET(_: Request, { params }: { params: Promise<{ handle: string }> }) {
  const handle = (await params).handle.replace(/^@/, "").replace(/[^\w]/g, "").slice(0, 32).toLowerCase();
  const calls = storeEnabled() ? await loadCalls(handle) : [];
  const s = computeStats(handle, calls);
  const fonts: { name: string; data: Buffer; weight: 400 | 600 | 800 | 900; style: "normal" }[] = [];
  for (const w of [400, 600, 800, 900] as const) { const d = read("assets", "fonts", `archivo-latin-${w}-normal.woff`); if (d) fonts.push({ name: "Archivo", data: d, weight: w, style: "normal" }); }
  const wr = s.winRate;
  const tone = s.avgReturn == null ? MUTED : s.avgReturn >= 0 ? UP : DOWN;

  const Stat = ({ k, v, c, sub }: { k: string; v: string; c?: string; sub?: string }) => (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6, padding: "20px 24px", borderRadius: 12, border: `1px solid ${LINE}`, background: PANEL }}>
      <span style={{ fontSize: 18, color: MUTED, letterSpacing: 1 }}>{k}</span>
      <span style={{ fontSize: 56, fontWeight: 900, letterSpacing: -2, lineHeight: 1, color: c ?? FG }}>{v}</span>
      {sub ? <span style={{ fontSize: 18, color: MUTED }}>{sub}</span> : null}
    </div>
  );

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 44, fontFamily: "Archivo, sans-serif", color: FG, background: BG, borderLeft: `10px solid ${tone}` }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <div style={{ width: 96, height: 96, borderRadius: 48, background: PANEL, border: `2px solid ${LINE}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 40, fontWeight: 900 }}>{handle.slice(0, 2).toUpperCase()}</div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: 60, fontWeight: 900, letterSpacing: -2, lineHeight: 1 }}>{`@${handle}`}</span>
              <span style={{ fontSize: 24, color: MUTED, marginTop: 8 }}>{s.calls ? `${s.calls} calls · ${s.wins}W ${s.losses}L · ${s.open} open${s.favouriteCoin ? ` · mostly ${s.favouriteCoin}` : ""}` : "No calls yet"}</span>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 24, fontWeight: 700 }}><div style={{ width: 12, height: 12, borderRadius: 6, background: tone }} /><span>xPerp</span></div>
        </div>

        <div style={{ display: "flex", gap: 16 }}>
          <Stat k="WIN RATE" v={wr == null ? "-" : `${Math.round(wr * 100)}%`} c={wr == null ? MUTED : wr >= 0.5 ? UP : DOWN} sub="over closed calls" />
          <Stat k="AVG RETURN" v={s.avgReturn == null ? "-" : pct(s.avgReturn)} c={tone} sub="per closed call" />
          <Stat k="BEST" v={s.best?.pnlPct == null ? "-" : pct(s.best.pnlPct)} c={UP} sub={s.best ? `${s.best.position.c} ${s.best.position.s === 1 ? "long" : "short"} ${s.best.position.l}x` : undefined} />
          <Stat k="WORST" v={s.worst?.pnlPct == null ? "-" : pct(s.worst.pnlPct)} c={DOWN} sub={s.worst ? `${s.worst.position.c} ${s.worst.position.s === 1 ? "long" : "short"} ${s.worst.position.l}x` : undefined} />
        </div>

        <span style={{ fontSize: 22, color: MUTED }}>{`Every call stamped at the moment it was made. Paper positions on ${SRC} prices.`}</span>
      </div>
    ),
    { width: 1200, height: 630, fonts: fonts.length ? fonts : undefined, headers: { "cache-control": "public, max-age=60, s-maxage=60" } },
  );
}
