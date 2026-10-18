// Right-hand rail on the card page (wide screens): who made the call, their record, their other
// open calls, and what else is open on this market. Context that makes the receipt worth more.
import Link from "next/link";
import Avatar from "./Avatar";
import CoinIcon from "./CoinIcon";
import { fmtAgo, fmtPct, fmtPrice, sideName, type Position } from "@/lib/position";
import type { ProfileStats, CallRow } from "@/lib/stats";

export interface RailData {
  stats: ProfileStats | null;
  theirs: CallRow[];                                  // caller's other open calls
  sameMarket: { id: string; position: Position; pnlPct: number | null }[]; // other open calls on this coin
}

const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";
const pctClass = (n: number | null) => (n == null ? "" : n >= 0 ? "up" : "down");

export default function CallRail({ p, tails, data }: { p: Position; tails: number; data: RailData }) {
  const s = data.stats;
  return (
    <aside className="rail" aria-label="About this call">
      {p.by ? (
        <section className="railbox">
          <Link href={`/u/${p.by}`} className="railwho">
            <Avatar handle={p.by} size={44} />
            <span>
              <b>@{p.by}</b>
              <small>{s && s.calls ? `${s.calls} call${s.calls === 1 ? "" : "s"}${s.verified ? ` · ${s.verified} via @${BOT}` : " · none via the bot yet"}` : "First call"}</small>
            </span>
          </Link>
          {s && s.closed > 0 && (
            <dl className="railstats">
              <div><dt>Win rate</dt><dd>{s.winRate == null ? "-" : `${Math.round(s.winRate * 100)}%`}</dd></div>
              <div><dt>Avg return</dt><dd className={pctClass(s.avgReturn)}>{s.avgReturn == null ? "-" : fmtPct(s.avgReturn)}</dd></div>
              <div><dt>Record</dt><dd>{s.wins}W {s.losses}L</dd></div>
              <div><dt>Streak</dt><dd className={s.streak?.kind === "win" ? "up" : s.streak ? "down" : ""}>{s.streak ? `${s.streak.n}${s.streak.kind === "win" ? "W" : "L"}` : "-"}</dd></div>
            </dl>
          )}
          {s && s.closed === 0 && s.calls > 0 && <p className="railnote">Nothing settled yet, so no record to show. {s.open} open right now.</p>}
          <div className="railrow">
            <span className="muted">Tailed or faded</span><b>{tails}×</b>
          </div>
          {p.src !== "x" && <p className="railnote">Opened on the site with a typed handle, so it isn't tied to this X account. Calls tweeted at @{BOT} are.</p>}
        </section>
      ) : (
        <section className="railbox"><p className="railnote">Opened without a handle. Anonymous calls don't build a record.</p></section>
      )}

      {data.theirs.length > 0 && (
        <section className="railbox">
          <h2 className="railh">More from @{p.by}</h2>
          <ul className="raillist">
            {data.theirs.map((r) => (
              <li key={r.id}>
                <Link href={`/p/${r.id}`} className="railcall">
                  <CoinIcon coin={r.position.c} size={18} />
                  <span className="rc-what"><b>{r.position.c}</b> {sideName(r.position.s)} {r.position.l}x</span>
                  <span className="rc-age muted">{fmtAgo(Date.now() - r.position.ts)}</span>
                  <b className={`rc-pnl num ${pctClass(r.pnlPct)}`}>{r.pnlPct == null ? "…" : fmtPct(r.pnlPct)}</b>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.sameMarket.length > 0 && (
        <section className="railbox">
          <h2 className="railh">Also open on {p.c}</h2>
          <ul className="raillist">
            {data.sameMarket.map((r) => (
              <li key={r.id}>
                <Link href={`/p/${r.id}`} className="railcall three">
                  <span className={`side ${sideName(r.position.s)} sm`}>{sideName(r.position.s).toUpperCase()} {r.position.l}x</span>
                  <span className="rc-what">{r.position.by ? `@${r.position.by}` : "anon"} <span className="muted">from {fmtPrice(r.position.e)}</span></span>
                  <b className={`rc-pnl num ${pctClass(r.pnlPct)}`}>{r.pnlPct == null ? "…" : fmtPct(r.pnlPct)}</b>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
