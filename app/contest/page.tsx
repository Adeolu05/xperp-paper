import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import Avatar from "@/components/Avatar";
import { loadContest } from "@/lib/contestBoard";
import { BANKROLL, CONTEST_END, CONTEST_HOURS, CONTEST_START, MIN_ACCOUNT_DAYS, PRIZES, STAKE, fmtMoney } from "@/lib/contest";
import { storeEnabled } from "@/lib/store";
import { fmtAgo, fmtPct } from "@/lib/position";

export const dynamic = "force-dynamic";

const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";
const prizes = `${PRIZES.slice(0, -1).map(fmtMoney).join(", ")} and ${fmtMoney(PRIZES[PRIZES.length - 1])}`;
const desc = `${CONTEST_HOURS} hours. ${fmtMoney(BANKROLL)} in paper money each, ${fmtMoney(STAKE)} a call through @${BOT}. The biggest balances win ${prizes}.`;
export const metadata: Metadata = { title: "Contest | xPerp", description: desc, openGraph: { title: "Contest | xPerp", description: desc, images: ["/brand-og"] }, twitter: { card: "summary_large_image", title: "Contest | xPerp", description: desc, images: ["/brand-og"] } };

const when = (ms: number) => new Date(ms).toLocaleString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).replace(/,(?= \d\d:)/, " at") + " UTC";

export default async function Contest() {
  const now = Date.now();
  const board = storeEnabled() ? await loadContest() : { ranked: [], young: [], started: now >= CONTEST_START, over: now >= CONTEST_END };
  const { ranked, young, started, over } = board;
  const status = !started ? `Starts ${when(CONTEST_START)}, in ${fmtAgo(CONTEST_START - now)}. Ends ${when(CONTEST_END)}.`
    : !over ? `Live now. Ends ${when(CONTEST_END)}, in ${fmtAgo(CONTEST_END - now)}.`
    : `Ended ${when(CONTEST_END)}. Calls still open then are counted at that minute's price.`;
  return (
    <main className="shell">
      <Nav />
      <div className="pagehead">
        <h1>{CONTEST_HOURS}-hour contest</h1>
        <p className="lede">Everyone starts with {fmtMoney(BANKROLL)} in paper money. Each call you tweet at @{BOT} stakes {fmtMoney(STAKE)} of it. The three biggest balances at the end win {prizes}.</p>
      </div>
      <p className="note contest-status" role="status">{status}</p>
      <section className="panel calls leaders">
        <div className="tabs"><h2 className="tabh">Standings <span className="count">{ranked.length}</span></h2></div>
        {ranked.length === 0 ? (
          <div className="empty">{started ? <>Nobody is in yet. Tweet <b>@{BOT} long SOL 1000x</b> to get in with {fmtMoney(BANKROLL)}.</> : <>Nobody is in yet. Your first call at @{BOT} after the start puts you in.</>}</div>
        ) : (
          <div className="tablewrap"><table>
            <thead><tr><th>#</th><th>Caller</th><th>Balance</th><th>Prize</th><th className="hide-sm">Calls</th><th>Open</th><th className="hide-sm">Best call</th></tr></thead>
            <tbody>
              {ranked.map((s, i) => (
                <tr key={s.handle}>
                  <td className="num">{i + 1}</td>
                  <td><Link className="caller" href={`/u/${s.handle}`}><Avatar handle={s.handle} size={24} />@{s.handle}</Link></td>
                  <td className={`num ${s.balance > BANKROLL ? "up" : s.balance < BANKROLL ? "down" : ""}`}><b>{fmtMoney(s.balance)}</b></td>
                  <td className="num">{PRIZES[i] ? fmtMoney(PRIZES[i]) : ""}</td>
                  <td className="num muted hide-sm">{s.calls.length}</td>
                  <td className="num muted">{s.out ? "Out" : s.open}</td>
                  <td className="hide-sm">{s.best && <Link href={`/p/${s.best.row.id}`} className={s.best.pct >= 0 ? "up" : "down"}>{fmtPct(s.best.pct)} {s.best.row.position.c} {s.best.row.position.l.toLocaleString("en-US")}x</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
      {young.length > 0 && <p className="muted contest-young">Not counted, X account under {MIN_ACCOUNT_DAYS} days old: {young.map((h) => `@${h}`).join(", ")}</p>}
      <section className="panel contest-rules" aria-labelledby="crules">
        <div className="tabs"><h2 id="crules" className="tabh">How it works</h2></div>
        <ul>
          <li>Your first call at @{BOT} after the start puts you in with {fmtMoney(BANKROLL)}. There is no sign-up.</li>
          <li>Every call stakes {fmtMoney(STAKE)}, or all you have free if that&apos;s less. A win pays back the stake plus the profit. A liquidation loses it.</li>
          <li>Money in open calls isn&apos;t free. When it&apos;s all in open calls, a new call doesn&apos;t count until one closes. At {fmtMoney(0)} you&apos;re out.</li>
          <li>Reply &quot;@{BOT} close&quot; to close your latest call at the market price.</li>
          <li>Calls still open when the {CONTEST_HOURS} hours end count at that minute&apos;s price.</li>
          <li>Only tweets at @{BOT} count, not calls made on the site. X accounts under {MIN_ACCOUNT_DAYS} days old can&apos;t enter.</li>
          <li>Ties go to whoever got in first. Every call settles under the same <Link href="/rules">rules</Link> as always.</li>
        </ul>
        <p className="contest-paper">This round is paper money. Real money is coming to xperp soon.</p>
      </section>
    </main>
  );
}
