import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import HeroDemo from "@/components/landing/HeroDemo";
import LiveChips, { type ChipRow } from "@/components/landing/LiveChips";
import Tape from "@/components/landing/Tape";
import { getMany, listIds, storeEnabled } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "xPerp paper — trading calls with receipts",
  description: "Tweet a long or short at @xPerpBot. It opens a paper perp at the live Hyperliquid price and replies with a card that stays live inside X: PnL, target, stop, and a Tail button for everyone else.",
};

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
          <p className="lede">
            Tweet <b>@xPerpBot long BTC 20x tp 90k sl 75k</b>. It opens a paper position at the live Hyperliquid price
            and replies with a card that stays live inside the post, with a Tail button for everyone reading. When your
            target or stop hits, it replies again with the result.
          </p>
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

      <section className="steps" aria-labelledby="how">
        <h2 id="how">How it works</h2>
        <ol>
          <li>
            <span className="n">1</span>
            <h3>You tweet the call</h3>
            <p>Mention the bot with a side, a coin, leverage, and optionally a target and a stop. Plain words, any order: <i>short SOL 10x sl 200 tp 150</i> works. Or build it on the <Link href="/trade">trade page</Link> and post the link yourself.</p>
          </li>
          <li>
            <span className="n">2</span>
            <h3>The entry locks at the live price</h3>
            <p>The position opens at Hyperliquid's mid price that second. Entry, target, stop and time are signed into the link, so a number can't be edited after the fact. Change one character and the link stops working.</p>
          </li>
          <li>
            <span className="n">3</span>
            <h3>The card stays live inside X</h3>
            <p>The reply carries a card that renders in the post: a candle chart with your levels, PnL ticking with the market, and a liquidation line. People who like it press <b>Tail</b> and get the same setup; people who don't press <b>Fade</b> and take the other side.</p>
          </li>
          <li>
            <span className="n">4</span>
            <h3>The chart settles it</h3>
            <p>Outcomes come from Hyperliquid 1-minute candles. When a candle touches your target you're paid out; when it touches your stop you're out. If both touch in the same candle, the stop wins. Every settled call lands on your profile.</p>
          </li>
        </ol>
      </section>

      <section className="split">
        <div>
          <h2>If you make calls</h2>
          <p>Every call you've ever made, with its entry, its exit and its return, on one page nobody can edit. Win rate, average return, best and worst, current streak. Share <i>/u/yourhandle</i> instead of a screenshot.</p>
          <ul>
            <li>Entry taken from the market, not typed by you</li>
            <li>Leverage up to the market's own maximum</li>
            <li>Two card styles today, more coming, yours to choose per call</li>
            <li>Tailers are counted; when real-money tailing arrives, callers earn from it</li>
          </ul>
        </div>
        <div>
          <h2>If you follow them</h2>
          <p>Before you copy anyone, look at the receipts. The <Link href="/leaders">leaderboard</Link> ranks callers on closed calls only, equal margin, so a lucky 100x doesn't hide ten stopped-out ones.</p>
          <ul>
            <li>Tail a call in one tap with your own margin</li>
            <li>Fade it if you think they're wrong</li>
            <li>Open positions show live PnL on the profile, not just the wins</li>
            <li>Paper only for now, so you can be wrong for free</li>
          </ul>
        </div>
      </section>

      <section className="rules" aria-labelledby="rules">
        <h2 id="rules">The rules, in full</h2>
        <dl>
          <div><dt>Prices</dt><dd>Hyperliquid perpetuals, mid price. The same feed its own traders see.</dd></div>
          <div><dt>Entry</dt><dd>The mid price at the second the call is opened. Never editable.</dd></div>
          <div><dt>Liquidation</dt><dd>Entry moved against you by 1 ÷ leverage, less a 0.5% buffer. A 20x long is gone at about −4.5%.</dd></div>
          <div><dt>Settlement</dt><dd>1-minute candles. High touches target, you win; low touches stop, you lose. Same candle, stop wins. A stop set beyond liquidation never fills; the liquidation does.</dd></div>
          <div><dt>Closing early</dt><dd>You can close at the market any time: reply <i>@xPerpBot close</i>, or use the button on your card. The result counts like any other.</dd></div>
          <div><dt>Expiry</dt><dd>A call with nothing left to hit settles at the market after 7 days, so nothing stays open forever.</dd></div>
          <div><dt>Return</dt><dd>Percent of margin, so 20x and a 5% move is +100%. Capped at −100%.</dd></div>
          <div><dt>Fees and funding</dt><dd>None. It's paper. We'll say so loudly when that changes.</dd></div>
          <div><dt>Verified calls</dt><dd>A call tweeted at the bot is tied to a real X handle. A call opened on the site carries whatever handle was typed, is marked “via web”, and never ranks.</dd></div>
        </dl>
      </section>

      <section className="syntax" aria-labelledby="syntax">
        <h2 id="syntax">What the bot understands</h2>
        <p className="lede">Mention it anywhere in the tweet. It picks out the side, the coin, the leverage and any levels, and ignores the rest.</p>
        <div className="examples">
          <code>@xPerpBot long BTC 20x tp 90k sl 75k</code>
          <code>@xPerpBot short $ETH x10 target 3000 stop 3400</code>
          <code>@xPerpBot buy sol 5x</code>
          <code>@xPerpBot open 50x long on hype tp 60 sl 48</code>
        </div>
        <p className="fine">Leverage defaults to 1x if you leave it out. Targets and stops are optional, but a call with no stop is marked as such on the card.</p>
      </section>

      <section className="next">
        <h2>What's next</h2>
        <p className="lede">Paper first, on purpose: the ranking has to mean something before money touches it. After that, Tail becomes a real order routed through a perp DEX with a small fee, and the callers with the most tailers earn a share. More card styles, and a smarter parser for messier tweets.</p>
        <div className="hero-cta">
          <Link className="btn" href="/trade">Open a call</Link>
          <a className="btn ghost" href="https://x.com/intent/tweet?text=%40xPerpBot%20long%20BTC%2020x%20tp%2090k%20sl%2075k" target="_blank" rel="noreferrer">Tweet one instead</a>
        </div>
      </section>

      <footer className="foot">
        <span>xPerp paper. Paper positions on Hyperliquid prices. Not advice, not custody, not a broker.</span>
        <span><a href="https://github.com/Adeolu05/xperp-paper" target="_blank" rel="noreferrer">Source</a></span>
      </footer>
    </main>
  );
}
