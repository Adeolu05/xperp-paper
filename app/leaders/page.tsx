import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import { loadLeaders } from "@/lib/leaders";
import { storeEnabled } from "@/lib/store";
import { fmtPct } from "@/lib/position";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Leaders — xPerp", description: "Callers ranked by average return on closed paper calls." };

const MIN = 3;

export default async function Leaders() {
  const enabled = storeEnabled();
  const { ranked, unranked } = enabled ? await loadLeaders(MIN) : { ranked: [], unranked: [] };
  return (
    <main className="shell">
      <Nav />
      <div className="pagehead">
        <h1>Leaders</h1>
        <p className="lede">Average return per closed call, then win rate. {MIN} closed calls to get ranked. Paper positions, equal margin, Hyperliquid prices.</p>
      </div>
      {!enabled && <div className="note warn" style={{ marginBottom: 12 }}>The leaderboard isn't switched on for this deployment yet.</div>}
      <section className="panel calls leaders">
        <div className="tabs"><button type="button" role="tab" aria-selected>Ranked <span className="count">{ranked.length}</span></button></div>
        {ranked.length === 0 ? <div className="empty">Nobody has {MIN} closed calls yet. <Link href="/trade">Open a call</Link> with your handle on it and you're on the way.</div> : (
          <div className="tablewrap"><table>
            <thead><tr><th>#</th><th>Caller</th><th>Avg return</th><th>Win rate</th><th>Record</th><th>Total</th><th>Open</th><th>Avg lev</th><th>Streak</th></tr></thead>
            <tbody>
              {ranked.map((s, i) => (
                <tr key={s.handle}>
                  <td className="num">{i + 1}</td>
                  <td><Link className="bylink" href={`/u/${s.handle}`}>@{s.handle}</Link></td>
                  <td className={`num ${(s.avgReturn ?? 0) >= 0 ? "up" : "down"}`}>{fmtPct(s.avgReturn ?? 0)}</td>
                  <td className={`num ${(s.winRate ?? 0) >= 0.5 ? "up" : "down"}`}>{Math.round((s.winRate ?? 0) * 100)}%</td>
                  <td className="num muted">{s.wins}W {s.losses}L</td>
                  <td className={`num ${(s.totalReturn ?? 0) >= 0 ? "up" : "down"}`}>{fmtPct(s.totalReturn ?? 0)}</td>
                  <td className="num muted">{s.open}</td>
                  <td className="num muted">{s.avgLeverage?.toFixed(0)}x</td>
                  <td className={`num ${s.streak?.kind === "win" ? "up" : "down"}`}>{s.streak ? `${s.streak.n}${s.streak.kind === "win" ? "W" : "L"}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
      {unranked.length > 0 && (
        <section className="panel calls" style={{ marginTop: 12 }}>
          <div className="tabs"><button type="button" role="tab" aria-selected>Not yet ranked <span className="count">{unranked.length}</span></button></div>
          <div className="tablewrap"><table>
            <thead><tr><th>Caller</th><th>Calls</th><th>Closed</th><th>Open</th><th>Needs</th></tr></thead>
            <tbody>
              {unranked.map((s) => (
                <tr key={s.handle}>
                  <td><Link className="bylink" href={`/u/${s.handle}`}>@{s.handle}</Link></td>
                  <td className="num">{s.calls}</td><td className="num">{s.closed}</td><td className="num">{s.open}</td>
                  <td className="muted">{MIN - s.closed} more closed</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>
      )}
    </main>
  );
}
