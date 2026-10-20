import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import HeroDemo from "@/components/landing/HeroDemo";
import LiveChips, { type ChipRow } from "@/components/landing/LiveChips";
import Tape from "@/components/landing/Tape";
import TryIt from "@/components/landing/TryIt";
import Lifecycle from "@/components/landing/Lifecycle";
import Features from "@/components/landing/Features";
import { getMany, listIds, storeEnabled } from "@/lib/store";
import { SOURCE_NAME as SRC } from "@/lib/prices";

export const dynamic = "force-dynamic";
const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";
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
          <p className="kicker eyebrow">Paper perps, posted on X</p>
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
        <div className="sechead">
          <div><span className="eyebrow">01 / How it works</span><h2 id="how">The life of a call</h2></div>
          <p className="sub">One tweet, four moments. Nothing to install, nothing to sign.</p>
        </div>
        <Lifecycle src={SRC} />
      </section>

      <section className="what" aria-labelledby="what">
        <div className="sechead">
          <div><span className="eyebrow">02 / What you get</span><h2 id="what">Receipts, not screenshots</h2></div>
          <p className="sub">For the people making calls and the people deciding whether to follow them.</p>
        </div>
        <Features src={SRC} bot={BOT} />
      </section>

      <section className="rules" aria-labelledby="rules">
        <div className="rules-copy">
          <span className="eyebrow">03 / The rules</span>
          <h2 id="rules">Graded the same way, every time</h2>
          <p className="sub">Thirteen lines. They apply to every call on the site, yours included, and they're printed here once so nobody has to take our word for it later.</p>
          <p className="fine">Paper only for now, so you can be wrong for free. The code is <a href="https://github.com/Adeolu05/xperp-paper" target="_blank" rel="noreferrer">open</a>.</p>
        </div>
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
            <div><dt>GAPS</dt><dd>price jumped past a level: fills at the open</dd></div>
            <div><dt>STOP PAST LIQ</dt><dd>never fills, the liquidation does</dd></div>
            <div><dt>CLOSE EARLY</dt><dd>reply "@{BOT} close" or tap Close</dd></div>
            <div><dt>TAIL ON X</dt><dd>reply "tail" or "fade" under any call</dd></div>
            <div><dt>EXPIRY</dt><dd>nothing hit in 7 days: settles at market</dd></div>
            <div><dt>RETURN</dt><dd>% of margin. 20x × 5% = +100%. Floor -100%</dd></div>
            <div><dt>FEES, FUNDING</dt><dd>none, it is paper</dd></div>
            <div><dt>RANKED</dt><dd>only calls tweeted at the bot</dd></div>
          </dl>
          <div className="rc-total"><span>HIDDEN RULES</span><b>0</b></div>
          <p className="rc-foot">Paper positions. Not advice, not custody, not a broker.</p>
        </div>
      </section>

      <section className="close" aria-labelledby="close">
        <span className="eyebrow">04 / Your turn</span>
        <h2 id="close">Your next call, graded.</h2>
        <p className="sub">Tweet it at @{BOT} or open it here. Either way it gets a card, a page and a place on the record.</p>
        <div className="hero-cta center">
          <a className="btn" href={`https://x.com/intent/tweet?text=%40${BOT}%20long%20BTC%2020x%20tp%2090k%20sl%2075k`} target="_blank" rel="noreferrer">Tweet a call</a>
          <Link className="btn ghost" href="/trade">Open one on the site</Link>
        </div>
        <ol className="road" aria-label="What's next">
          <li><span className="n">Now</span><b>Paper calls</b><span>Cards, pages, the leaderboard. Free to be wrong.</span></li>
          <li><span className="n">Next</span><b>Real Tail</b><span>Tail becomes a real order through a perp DEX, with a small fee.</span></li>
          <li><span className="n">Then</span><b>Callers earn</b><span>The callers with the most tailers take a share of those fees.</span></li>
        </ol>
      </section>

      <footer className="foot">
        <span>xPerp paper. Paper positions on {SRC} prices. Not advice, not custody, not a broker.</span>
        <span><Link href="/terms">Terms</Link> · <a href="https://github.com/Adeolu05/xperp-paper" target="_blank" rel="noreferrer">Source</a></span>
      </footer>
    </main>
  );
}
