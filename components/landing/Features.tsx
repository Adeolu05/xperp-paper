// Six things the product does, each with a small drawing made of the same parts the product uses.
// Static, server-rendered. Numbers are illustrative.
import Link from "next/link";

// Twelve candles, the last one touching the target line.
const CANDLES = [[40, 52], [50, 44], [44, 58], [56, 50], [50, 62], [60, 55], [55, 66], [64, 60], [60, 72], [70, 66], [66, 80], [78, 92]];
const CW = 240, CH = 96, LO = 34, HI = 100;
const Y = (v: number) => CH - ((v - LO) / (HI - LO)) * CH;

function Candles() {
  const slot = CW / CANDLES.length;
  return (
    <svg className="fig-svg" viewBox={`0 0 ${CW} ${CH}`} preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" y1={Y(92)} x2={CW} y2={Y(92)} stroke="var(--up)" strokeDasharray="4 4" strokeOpacity=".8" />
      {CANDLES.map(([o, c], i) => {
        const x = i * slot + slot / 2, up = c >= o, hi = Math.max(o, c) + 3, lo = Math.min(o, c) - 3;
        return (
          <g key={i} stroke={up ? "var(--up)" : "var(--down)"} fill={up ? "var(--up)" : "var(--down)"}>
            <line x1={x} y1={Y(hi)} x2={x} y2={Y(lo)} />
            <rect x={x - slot * 0.28} y={Y(Math.max(o, c))} width={slot * 0.56} height={Math.max(2, Math.abs(Y(o) - Y(c)))} rx="1" />
          </g>
        );
      })}
    </svg>
  );
}

export default function Features({ src, bot }: { src: string; bot: string }) {
  return (
    <ul className="feats">
      <li>
        <span className="eyebrow">Entry</span>
        <h3>Taken from the market, never typed</h3>
        <p>The entry is {src}'s price at the second the bot reads your tweet. It goes into a signed link, so nobody can move it later, including you.</p>
        <div className="fig fig-entry" aria-hidden="true">
          <span className="k">Entry</span>
          <b className="num">79,957.55</b>
          <span className="lock">signed 15:12:08</span>
        </div>
      </li>
      <li>
        <span className="eyebrow">Liquidation</span>
        <h3>Math you can check by hand</h3>
        <p>One divided by your leverage against you, less half a percent. Leverage goes up to the market's own maximum, and the liq price is on every card.</p>
        <div className="fig fig-math num" aria-hidden="true">
          <span>1 ÷ 20x</span><i>−</i><span>0.5%</span><i>=</i><b className="down">−4.5%</b>
        </div>
      </li>
      <li>
        <span className="eyebrow">Settlement</span>
        <h3>One-minute candles decide</h3>
        <p>Touch the target, you win. Touch the stop, you're out. Same candle, the stop wins the tie. The bot replies with the result when it happens.</p>
        <div className="fig fig-candles" aria-hidden="true">
          <Candles />
          <span className="tag up">TP touched</span>
        </div>
      </li>
      <li>
        <span className="eyebrow">Tail or fade</span>
        <h3>Pick a side on anyone's call</h3>
        <p>Every card has two buttons. Tail it with your own margin, or fade it if you think they're wrong. Tailers are counted on the call.</p>
        <div className="fig fig-tf" aria-hidden="true">
          <span className="t">Tail long</span><span className="f">Fade short</span>
          <span className="cnt">12 tailing · 3 fading</span>
        </div>
      </li>
      <li>
        <span className="eyebrow">Your page</span>
        <h3>A record nobody can edit</h3>
        <p>Every call you've made with its entry, exit and return, at <i>/u/yourhandle</i>. Open positions show live PnL there too, not just the wins.</p>
        <div className="fig fig-stats" aria-hidden="true">
          <div><span>Win rate</span><b>58%</b></div><div><span>Avg return</span><b className="up">+21.4%</b></div><div><span>Record</span><b>14W 10L</b></div><div><span>Streak</span><b className="up">3W</b></div>
        </div>
      </li>
      <li>
        <span className="eyebrow">Leaderboard</span>
        <h3>Ranked on closed calls only</h3>
        <p>Equal margin per call and a cap per call, so one lucky 100x can't hide ten stopped-out ones. Only calls tweeted at @{bot} count. <Link href="/leaders">See the board</Link>.</p>
        <div className="fig fig-board" aria-hidden="true">
          <div><i>1</i><span>@caller_one</span><b className="up">+412%</b><em>24 settled</em></div>
          <div><i>2</i><span>@caller_two</span><b className="up">+268%</b><em>17 settled</em></div>
          <div><i>3</i><span>@caller_three</span><b className="down">−34%</b><em>11 settled</em></div>
        </div>
      </li>
    </ul>
  );
}
