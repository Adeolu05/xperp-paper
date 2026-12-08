import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import { loadPlatformStats } from "@/lib/platform";
import { fmtPct } from "@/lib/position";

export const dynamic = "force-dynamic";
const desc = "Live usage numbers for xPerp: calls, tails, fades, real-money trades and settled results.";
export const metadata: Metadata = { title: "Stats | xPerp", description: desc, openGraph: { title: "Stats | xPerp", description: desc, images: ["/brand-og"] }, twitter: { card: "summary_large_image", title: "Stats | xPerp", description: desc, images: ["/brand-og"] } };

const grid: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 };
const tile: React.CSSProperties = { padding: 16, display: "grid", gap: 4, minWidth: 0 };

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="panel" style={tile}>
      <span className="muted" style={{ fontSize: 12 }}>{label}</span>
      <b className="num" style={{ fontSize: 26 }}>{value}</b>
      {sub && <span className="muted" style={{ fontSize: 12 }}>{sub}</span>}
    </div>
  );
}

const n = (v: number) => v.toLocaleString("en-US");

export default async function Stats() {
  const s = await loadPlatformStats();
  return (
    <main className="shell">
      <Nav />
      <div className="pagehead">
        <h1>Stats</h1>
        <p className="lede">Every number on this page comes straight from the calls stored by the bot and the terminal. Nothing is estimated.</p>
      </div>
      <section style={grid} aria-label="Totals">
        <Tile label="Calls" value={n(s.calls)} sub={`${n(s.viaX)} tweeted at the bot`} />
        <Tile label="Callers" value={n(s.callers)} />
        <Tile label="Tails" value={n(s.tails)} sub={`${n(s.fades)} fades`} />
        <Tile label="Real-money trades" value={n(s.real)} sub="on Jupiter" />
        <Tile label="Open now" value={n(s.open)} />
        <Tile label="Settled" value={n(s.settled)} sub={s.winRate == null ? undefined : `${Math.round(s.winRate * 100)}% closed in profit`} />
        <Tile label="Avg leverage" value={s.avgLeverage == null ? "-" : `${s.avgLeverage.toFixed(0)}x`} />
      </section>
      {s.markets.length > 0 && (
        <section className="panel calls" style={{ marginTop: 12 }}>
          <div className="tabs"><h2 className="tabh">Most called markets</h2></div>
          <div className="tablewrap"><table>
            <thead><tr><th>Market</th><th>Calls</th></tr></thead>
            <tbody>{s.markets.map((m) => <tr key={m.coin}><td>{m.coin}</td><td className="num">{n(m.n)}</td></tr>)}</tbody>
          </table></div>
        </section>
      )}
      <section className="panel calls" style={{ marginTop: 12 }}>
        <div className="tabs"><h2 className="tabh">Latest settled calls</h2></div>
        {s.latest.length === 0 ? <div className="empty">No settled calls yet.</div> : (
          <div className="tablewrap"><table>
            <thead><tr><th>Call</th><th>Caller</th><th>Result</th><th className="hide-sm">Closed</th></tr></thead>
            <tbody>{s.latest.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/p/${r.id}`}>{r.position.s === 1 ? "Long" : "Short"} {r.position.c} {r.position.l}x</Link></td>
                <td>{r.position.by ? <Link href={`/u/${r.position.by}`}>@{r.position.by}</Link> : <span className="muted">anon</span>}</td>
                <td className={`num ${(r.closed!.pnlPct) >= 0 ? "up" : "down"}`}>{fmtPct(r.closed!.pnlPct)}</td>
                <td className="muted hide-sm">{new Date(r.closed!.exitTime).toISOString().slice(0, 10)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </main>
  );
}
