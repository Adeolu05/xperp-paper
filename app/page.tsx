import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import HeroDemo from "@/components/landing/HeroDemo";
import LiveChips, { type ChipRow } from "@/components/landing/LiveChips";
import Tape from "@/components/landing/Tape";
import TryIt from "@/components/landing/TryIt";
import Lifecycle from "@/components/landing/Lifecycle";
import { getMany, listIds, storeEnabled } from "@/lib/store";
import { SOURCE_NAME as SRC } from "@/lib/prices";

export const dynamic = "force-dynamic";
// Title, description and share image come from the layout defaults.
export const metadata: Metadata = {};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function Landing({ searchParams }: Props) {
  // Old cards linked Tail/Fade to the root. Keep those buttons working.
  const q = await searchParams;
  if (q.tail || q.fade) redirect(`/trade?${q.tail ? `tail=${encodeURIComponent(String(q.tail))}` : `fade=${encodeURIComponent(String(q.fade))}`}`);

  // Open calls from the board float around the hero with live PnL (newest first, handles preferred).
  let chips: ChipRow[] = [];
  if (storeEnabled()) {
    try {
      const recent = (await getMany(await listIds("recent", 40))).filter((s) => !s.closed);
      chips = [...recent.filter((s) => s.position.by), ...recent.filter((s) => !s.position.by)].slice(0, 4).map((s) => ({ id: s.id, position: s.position }));
    } catch {}
  }

  return (
    <main className="shell land">
      <Nav />
      <Tape />

      <section className="hero">
        <div className="hero-copy">
          <p className="kicker">Paper perps, posted on X</p>
          <h1>Call it in a tweet. Let the chart grade you.</h1>
          <p className="lede">Mention the bot with a trade. It opens a paper position at the live {SRC} price and replies with a card that stays live in the post, so everyone can watch it play out, tail it or fade it.</p>
          <TryIt />
          <div className="hero-cta">
            <Link className="btn" href="/trade">Open a call</Link>
            <Link className="btn ghost" href="/leaders">See who's winning</Link>
          </div>
          <p className="fine">No wallet, no money, no sign-up. The receipt is the point.</p>
        </div>
        <div className="hero-card">
          <HeroDemo />
          <LiveChips rows={chips} />
          <p className="fine center">A demo call opened about half an hour ago at the real price, running live. {chips.length ? "The floating ones are real calls, open right now." : "Yours would carry your handle."}</p>
        </div>
      </section>

      <section className="how" aria-labelledby="how">
        <div className="sechead"><div><span className="eyebrow">01 / How it works</span><h2 id="how">The life of a call</h2></div><span className="fine">An example. Yours runs on live prices.</span></div>
        <Lifecycle src={SRC} />
      </section>

      <section className="split">
        <div>
          <span className="eyebrow">02 / Callers</span>
          <h2>If you make calls</h2>
          <p>Every call you've ever made, with its entry, its exit and its return, on one page nobody can edit. Win rate, average return, best and worst, current streak. Share <i>/u/yourhandle</i> instead of a screenshot.</p>
          <div className="viz viz-stats" aria-hidden="true">
            <div><span>Win rate</span><b>58%</b></div><div><span>Avg return</span><b className="up">+21.4%</b></div><div><span>Record</span><b>14W 10L</b></div><div><span>Streak</span><b className="up">3W</b></div>
          </div>
          <ul>
            <li>Entry taken from the market, not typed by you</li>
            <li>Leverage up to the market's own maximum</li>
            <li>Two card styles today, more coming, yours to choose per call</li>
            <li>Tailers are counted; when real-money tailing arrives, callers earn from it</li>
          </ul>
        </div>
        <div>
          <span className="eyebrow">03 / Followers</span>
          <h2>If you follow them</h2>
          <p>Before you copy anyone, look at the receipts. The <Link href="/leaders">leaderboard</Link> ranks callers on closed calls only, equal margin, so a lucky 100x doesn't hide ten stopped-out ones.</p>
          <div className="viz viz-board" aria-hidden="true">
            <div><i>1</i><span>@caller_one</span><b className="up">+412%</b><em>24 settled</em></div>
            <div><i>2</i><span>@caller_two</span><b className="up">+268%</b><em>17 settled</em></div>
            <div><i>3</i><span>@caller_three</span><b className="down">-34%</b><em>11 settled</em></div>
          </div>
          <ul>
            <li>Tail a call in one tap with your own margin</li>
            <li>Fade it if you think they're wrong</li>
            <li>Open positions show live PnL on the profile, not just the wins</li>
            <li>Paper only for now, so you can be wrong for free</li>
          </ul>
        </div>
      </section>

      <section className="rules" aria-labelledby="rules">
        <div className="sechead"><div><span className="eyebrow">04 / The rules</span><h2 id="rules">Graded the same way, every time</h2></div><span className="fine">Printed once. Applies to every call, yours included.</span></div>
        <div className="receipt">
          <div className="rc-head">
            <span className="rc-brand">xPerp</span>
            <strong className="rc-title">The rules, in full</strong>
            <span className="rc-sub">Every call is graded the same way.</span>
          </div>
          <dl>
            <div><dt>PRICES</dt><dd>{SRC === "Pyth" ? "Pyth price feeds" : "Hyperliquid mid price"}</dd></div>
            <div><dt>ENTRY</dt><dd>price at the second you call it, never editable</dd></div>
            <div><dt>LIQUIDATION</dt><dd>1 ÷ leverage against you, less 0.5%. 20x ≈ -4.5%</dd></div>
            <div><dt>SETTLEMENT</dt><dd>1-min candles. Touch target: win. Touch stop: out</dd></div>
            <div><dt>SAME CANDLE</dt><dd>stop wins the tie</dd></div>
            <div><dt>STOP PAST LIQ</dt><dd>never fills, the liquidation does</dd></div>
            <div><dt>CLOSE EARLY</dt><dd>reply "@xPerpBot close" or tap Close</dd></div>
            <div><dt>EXPIRY</dt><dd>nothing hit in 7 days: settles at market</dd></div>
            <div><dt>RETURN</dt><dd>% of margin. 20x × 5% = +100%. Floor -100%</dd></div>
            <div><dt>FEES, FUNDING</dt><dd>none, it is paper</dd></div>
            <div><dt>RANKED</dt><dd>only calls tweeted at the bot</dd></div>
          </dl>
          <div className="rc-total"><span>HIDDEN RULES</span><b>0</b></div>
          <p className="rc-foot">Paper positions. Not advice, not custody, not a broker.</p>
        </div>
      </section>

      <section className="next">
        <span className="eyebrow">05 / Roadmap</span>
        <h2>What's next</h2>
        <p className="lede">Paper first, on purpose: the ranking has to mean something before money touches it. After that, Tail becomes a real order routed through a perp DEX with a small fee, and the callers with the most tailers earn a share. More card styles, and a smarter parser for messier tweets.</p>
        <div className="hero-cta">
          <Link className="btn" href="/trade">Open a call</Link>
          <a className="btn ghost" href="https://x.com/intent/tweet?text=%40xPerpBot%20long%20BTC%2020x%20tp%2090k%20sl%2075k" target="_blank" rel="noreferrer">Tweet one instead</a>
        </div>
      </section>

      <footer className="foot">
        <span>xPerp paper. Paper positions on {SRC} prices. Not advice, not custody, not a broker.</span>
        <span><a href="https://github.com/Adeolu05/xperp-paper" target="_blank" rel="noreferrer">Source</a></span>
      </footer>
    </main>
  );
}
