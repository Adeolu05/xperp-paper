import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import Avatar from "@/components/Avatar";
import { loadLeaders, MIN_CLOSED } from "@/lib/leaders";
import { CAP } from "@/lib/stats";
import { storeEnabled } from "@/lib/store";
import { fmtPct } from "@/lib/position";
import { SOURCE_NAME as SRC } from "@/lib/prices";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Leaders | xPerp", description: "Callers ranked on settled calls made through the bot.", openGraph: { title: "Leaders | xPerp", description: "Callers ranked on settled calls made through the bot.", images: ["/brand-og"] }, twitter: { card: "summary_large_image", title: "Leaders | xPerp", description: "Callers ranked on settled calls made through the bot.", images: ["/brand-og"] } };

const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";

export default async function Leaders() {
  const enabled = storeEnabled();
  const { ranked, unranked } = enabled ? await loadLeaders() : { ranked: [], unranked: [] };
  return (
    <main className="shell">
      <Nav />
      <div className="pagehead">
        <h1>Leaders</h1>
        <p className="lede">Only calls tweeted at @{BOT} count, because that's the only way we know the handle is real. Ranked by total return on settled calls with each call capped at +{CAP}%, then win rate. {MIN_CLOSED} settled calls to get on the board.</p>
      </div>
      <section className="panel calls leaders">
        <div className="tabs"><h2 className="tabh">Ranked <span className="count">{ranked.length}</span></h2></div>
        {ranked.length === 0 ? <div className="empty">Nobody has {MIN_CLOSED} settled calls through @{BOT} yet. Tweet <b>@{BOT} long BTC 20x tp 90k sl 75k</b> and start the count.</div> : (
          <div className="tablewrap"><table>
            <thead><tr><th>#</th><th>Caller</th><th>Score</th><th>Avg return</th><th>Win rate</th><th>Record</th><th>Open</th><th className="hide-sm">Avg lev</th><th className="hide-sm">Streak</th></tr></thead>
            <tbody>
              {ranked.map((s, i) => (
                <tr key={s.handle}>
                  <td className="num">{i + 1}</td>
                  <td><Link className="caller" href={`/u/${s.handle}`}><Avatar handle={s.handle} size={24} />@{s.handle}</Link></td>
                  <td className={`num ${(s.score ?? 0) >= 0 ? "up" : "down"}`}><b>{fmtPct(s.score ?? 0)}</b></td>
                  <td className={`num ${(s.avgReturn ?? 0) >= 0 ? "up" : "down"}`}>{fmtPct(s.avgReturn ?? 0)}</td>
                  <td className="num">{Math.round((s.winRate ?? 0) * 100)}%</td>
                  <td className="num muted">{s.wins}W {s.losses}L</td>
                  <td className="num muted">{s.open}</td>
                  <td className="num muted hide-sm">{s.avgLeverage?.toFixed(0)}x</td>
                  <td className={`num hide-sm ${s.streak?.kind === "win" ? "up" : "down"}`}>{s.streak ? `${s.streak.n}${s.streak.kind === "win" ? "W" : "L"}` : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
      {unranked.length > 0 && (
        <section className="panel calls" style={{ marginTop: 12 }}>
          <div className="tabs"><h2 className="tabh">Not yet ranked <span className="count">{unranked.length}</span></h2></div>
          <div className="tablewrap"><table>
            <thead><tr><th>Caller</th><th>Via @{BOT}</th><th>Settled</th><th>Open</th><th>Via web</th><th>Needs</th></tr></thead>
            <tbody>
              {unranked.map((s) => (
                <tr key={s.handle}>
                  <td><Link className="caller" href={`/u/${s.handle}`}><Avatar handle={s.handle} size={24} />@{s.handle}</Link></td>
                  <td className="num">{s.calls}</td><td className="num">{s.closed}</td><td className="num">{s.open}</td>
                  <td className="num muted">{s.web ? `${s.web} unverified` : "-"}</td>
                  <td className="muted">{MIN_CLOSED - s.closed} more settled</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>
      )}
      <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>Settled means the target, the stop or the liquidation price was touched by a {SRC} 1-minute candle. Open calls don't count until then.</p>
    </main>
  );
}
