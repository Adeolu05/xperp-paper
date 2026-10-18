// "How it works" as the life of one call: the tweet, the reply, the live card, the result.
// An illustrative example (labelled), drawn with the same parts the real product uses.
import CoinIcon from "../CoinIcon";

const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";
const PATH = [62, 66, 63, 70, 68, 75, 73, 80, 86, 83, 90, 96, 94, 101, 108, 105, 112];
const W = 220, H = 64, LO = 55, HI = 116;
const X = (i: number) => (i / (PATH.length - 1)) * W;
const Y = (v: number) => H - ((v - LO) / (HI - LO)) * H;
const line = PATH.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
const yE = Y(66);

export default function Lifecycle({ src }: { src: string }) {
  return (
    <ol className="life">
      <li>
        <div className="frame">
          <div className="mini-bubble"><span className="who">@you</span>@{BOT} long BTC 20x tp 84k sl 79k</div>
        </div>
        <h3>You tweet the call</h3>
        <p>Side, coin, leverage, and a target and stop if you want them. Plain words, any order.</p>
      </li>
      <li>
        <div className="frame">
          <div className="mini-bubble bot"><span className="who">@{BOT}</span>paper LONG BTC 20x, entry 81,905.50<br />TP 84,000 · SL 79,000 · liq 78,220</div>
        </div>
        <h3>The entry locks</h3>
        <p>Opened at {src}'s live price that second. Every number is signed into the link and can't be edited later.</p>
      </li>
      <li>
        <div className="frame">
          <div className="mini-card">
            <div className="mc-top"><span className="mc-id"><CoinIcon coin="BTC" size={18} />BTC</span><span className="side long sm">LONG 20x</span></div>
            <div className="mc-pnl">+18.40%</div>
            <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" aria-hidden="true">
              <line x1="0" y1={yE} x2={W} y2={yE} stroke="currentColor" strokeOpacity=".5" strokeDasharray="4 4" />
              <polyline points={line} fill="none" stroke="var(--up)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
            </svg>
            <div className="mc-btns"><span className="t">Tail long</span><span className="f">Fade short</span></div>
          </div>
        </div>
        <h3>The card stays live</h3>
        <p>PnL moves with the market inside the post. Readers tail it with their own margin, or fade it.</p>
      </li>
      <li>
        <div className="frame">
          <div className="mini-bubble bot result"><span className="who">@{BOT}</span>✅ TARGET HIT: @you long BTC 20x closed at 84,000 (+51.1%)</div>
        </div>
        <h3>The chart settles it</h3>
        <p>{src} 1-minute candles decide. The bot replies with the result and it goes on the caller's record.</p>
      </li>
    </ol>
  );
}
