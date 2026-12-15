import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import Avatar from "@/components/Avatar";
import CoinIcon from "@/components/CoinIcon";
import { computeStats, loadCalls } from "@/lib/profile";
import { isVerified } from "@/lib/stats";
import { storeEnabled } from "@/lib/store";
import { fmtAgo, fmtPct, fmtPrice, sideName, STATUS_LABEL } from "@/lib/position";
import { baseUrl } from "@/lib/url";
import { SOURCE_NAME as SRC } from "@/lib/prices";
import { earnings, realTailEnabled, CALLER_SHARE } from "@/lib/ledger";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ handle: string }> };
const clean = (h: string) => h.replace(/^@/, "").replace(/[^\w]/g, "").slice(0, 32).toLowerCase();
const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const handle = clean((await params).handle);
  const base = await baseUrl();
  const title = `@${handle} on xPerp`;
  const description = "Every call, with receipts. Win rate, average return, open positions.";
  return {
    title, description,
    openGraph: { title, description, images: [`${base}/u/${handle}/og`], url: `${base}/u/${handle}` },
    twitter: { card: "summary_large_image", title, description, images: [`${base}/u/${handle}/og`] },
  };
}

const pctClass = (n: number | null) => (n == null ? "" : n >= 0 ? "up" : "down");

export default async function Profile({ params }: Props) {
  const handle = clean((await params).handle);
  const enabled = storeEnabled();
  const calls = enabled ? await loadCalls(handle) : [];
  const verifiedRows = calls.filter(isVerified);
  const webRows = calls.filter((c) => !isVerified(c));
  // Stats come from bot-verified calls. With none, show the web calls but say so plainly.
  const statRows = verifiedRows.length ? verifiedRows : webRows;
  const unverifiedStats = verifiedRows.length === 0 && webRows.length > 0;
  const s = computeStats(handle, statRows);
  const earn = enabled ? await earnings(handle).catch(() => null) : null;
  const showEarn = !!earn && (realTailEnabled() || earn.tails > 0);
  // A real caller's page shows only their verified calls; anyone can type a handle on the site,
  // so unverified rows under a verified name would be an easy way to graffiti someone's record.
  const shown = verifiedRows.length ? verifiedRows : webRows;
  const openRows = shown.filter((c) => c.status === "open");
  const closedRows = shown.filter((c) => c.status !== "open");

  return (
    <main className="shell">
      <Nav />
      <header className="profile-head">
        <div className="profile-id">
          <Avatar handle={handle} />
          <div>
            <h1 className="handle">@{handle}</h1>
            <div className="profile-sub">
              {shown.length === 0 ? "No calls yet." : <>{shown.length} call{shown.length === 1 ? "" : "s"} since {s.firstCall ? fmtAgo(Date.now() - s.firstCall) : "-"} ago, {s.longs} long and {s.shorts} short{s.favouriteCoin ? <>, mostly {s.favouriteCoin}</> : null}.</>}
              {" "}<a className="xlink" href={`https://x.com/${handle}`} target="_blank" rel="noreferrer">x.com/{handle}</a>
            </div>
            <div className="proof">
              <span className="src x">{verifiedRows.length} via @{BOT}</span>
              {webRows.length > 0 && verifiedRows.length === 0 && <span className="src web">{webRows.length} via web, unverified</span>}
            </div>
          </div>
        </div>
        <dl className="profile-stats">
          <div><dt>Win rate</dt><dd className="num">{s.winRate == null ? "-" : `${Math.round(s.winRate * 100)}%`}<small>{s.wins}W {s.losses}L</small></dd></div>
          <div><dt>Avg return</dt><dd className={`num ${pctClass(s.avgReturn)}`}>{s.avgReturn == null ? "-" : fmtPct(s.avgReturn)}<small>per closed call</small></dd></div>
          <div><dt>Total return</dt><dd className={`num ${pctClass(s.totalReturn)}`}>{s.totalReturn == null ? "-" : fmtPct(s.totalReturn)}<small>as if every call risked $100</small></dd></div>
          <div><dt>Open</dt><dd className="num">{s.open}<small>live right now</small></dd></div>
          <div><dt>Avg leverage</dt><dd className="num">{s.avgLeverage == null ? "-" : `${s.avgLeverage.toFixed(0)}x`}<small>{s.streak ? `${s.streak.n} ${s.streak.kind}${s.streak.n === 1 ? "" : s.streak.kind === "win" ? "s" : "es"} in a row` : "no closed calls"}</small></dd></div>
        </dl>
      </header>

      {unverifiedStats && <div className="note warn unver">These numbers come from calls opened on the site with a typed handle, so they can't be tied to @{handle} on X. Calls tweeted at @{BOT} are verified and rank on the leaderboard.</div>}
      {!enabled && <div className="empty">No history here yet. If that's you: tweet <b>@{BOT} long BTC 20x tp 90k sl 75k</b> and it lands on this page.</div>}
      {enabled && calls.length === 0 && <div className="empty">No calls from @{handle} yet. If that's you: tweet <b>@{BOT} long BTC 20x tp 90k sl 75k</b> and it lands here with a live card.</div>}

      {showEarn && earn && (
        <section className="panel earn" aria-labelledby="earn">
          <div className="earn-head"><h2 id="earn" className="tabh">Earned from tailers</h2><span className="muted">{Math.round(CALLER_SHARE * 100)}% of xPerp's fee on every real-money tail of @{handle}'s calls</span></div>
          <dl className="earn-stats">
            <div><dt>Earned</dt><dd className="num">${earn.earnedUsd.toFixed(2)}<small>{earn.paidUsd > 0 ? `$${earn.paidUsd.toFixed(2)} paid out` : "nothing paid out yet"}</small></dd></div>
            <div><dt>Real tails</dt><dd className="num">{earn.tails}<small>{earn.wallets} wallet{earn.wallets === 1 ? "" : "s"}</small></dd></div>
            <div><dt>Tailed volume</dt><dd className="num">${Math.round(earn.volumeUsd).toLocaleString()}<small>notional, all venues</small></dd></div>
          </dl>
          {earn.tails === 0 && <p className="muted" style={{ fontSize: 12, margin: 0 }}>Real-money tailing isn't live yet. When it is, every tail of a call from this page shows up here.</p>}
        </section>
      )}

      {(s.best || s.worst) && (
        <div className="bw">
          {s.best && <Link href={`/p/${s.best.id}`} className="panel bwcard"><span className="k">Best call</span><span className={`v num ${pctClass(s.best.pnlPct)}`}>{fmtPct(s.best.pnlPct as number)}</span><span className="muted">{s.best.position.c} {sideName(s.best.position.s)} {s.best.position.l}x, entry {fmtPrice(s.best.position.e)}</span></Link>}
          {s.worst && s.worst.id !== s.best?.id && <Link href={`/p/${s.worst.id}`} className="panel bwcard"><span className="k">Worst call</span><span className={`v num ${pctClass(s.worst.pnlPct)}`}>{fmtPct(s.worst.pnlPct as number)}</span><span className="muted">{s.worst.position.c} {sideName(s.worst.position.s)} {s.worst.position.l}x, entry {fmtPrice(s.worst.position.e)}</span></Link>}
        </div>
      )}

      {([["Open calls", openRows], ["Settled calls", closedRows]] as const).map(([title, rows]) => (
        <section key={title} className="panel calls" style={{ marginTop: 12 }}>
          <div className="tabs"><h2 className="tabh">{title} <span className="count">{rows.length}</span></h2></div>
          {rows.length === 0
            ? <div className="empty">{title === "Open calls" ? "Nothing open right now." : "Nothing has hit a target or stop yet."}</div>
            : (
              <div className="tablewrap">
                <table>
                  <thead><tr><th>Market</th><th>Side</th><th>PnL</th><th>Status</th><th>Via</th><th>Age</th><th>Entry</th><th>{title === "Open calls" ? "Mark" : "Exit"}</th><th className="hide-sm">Target</th><th className="hide-sm">Stop</th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td><Link href={`/p/${r.id}`} className="mcoin rowlink"><CoinIcon coin={r.position.c} size={18} /><b>{r.position.c}</b></Link></td>
                        <td><span className={`side ${sideName(r.position.s)}`}>{sideName(r.position.s).toUpperCase()} {r.position.l}x</span></td>
                        <td className={`num ${pctClass(r.pnlPct)}`}><b>{r.pnlPct == null ? "…" : fmtPct(r.pnlPct)}</b></td>
                        <td><span className={`status ${r.status}`}>{STATUS_LABEL[r.status]}</span></td>
                        <td>{r.position.tk ? (r.position.ref ? <a className="src x" href={r.position.ref} target="_blank" rel="noreferrer" title={`Tracked by @${r.position.tk}, doesn't rank`}>tracked</a> : <span className="src x">tracked</span>) : isVerified(r) ? (r.position.ref ? <a className="src x" href={r.position.ref} target="_blank" rel="noreferrer">X</a> : <span className="src x">X</span>) : <span className="src web">web</span>}</td>
                        <td className="num muted">{fmtAgo(Date.now() - r.position.ts)}</td>
                        <td className="num">{fmtPrice(r.position.e)}</td>
                        <td className="num">{r.exitPrice ? fmtPrice(r.exitPrice) : r.markPrice ? fmtPrice(r.markPrice) : "…"}</td>
                        <td className="num muted hide-sm">{r.position.t ? fmtPrice(r.position.t) : "-"}</td>
                        <td className="num muted hide-sm">{r.position.x ? fmtPrice(r.position.x) : "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        </section>
      ))}

      <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>Paper positions. Entries are {SRC} prices at the moment of the call; outcomes use every {SRC} price update. If a target and a stop are both touched in the same minute, the stop wins.</p>
    </main>
  );
}
