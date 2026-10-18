"use client";
// "How it works" as the life of one call. Numbered steps on the left; on the right a post that grows
// with the active step: the tweet, the bot's reply, the live card, the settled result.
// Steps advance on a timer, pause on hover, and any step can be clicked. An illustrative example.
import { useEffect, useMemo, useState } from "react";
import CoinIcon from "../CoinIcon";

const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";
const STEP_MS = 4200;

const PATH = [62, 66, 63, 70, 68, 75, 73, 80, 86, 83, 90, 96, 94, 101, 108, 105, 112];
const DONE = [...PATH, 118, 115, 124, 131, 128, 136, 142];
const W = 260, H = 72, LO = 55;
const pts = (arr: number[], hi: number) => arr.map((v, i) => `${((i / (arr.length - 1)) * W).toFixed(1)},${(H - ((v - LO) / (hi - LO)) * H).toFixed(1)}`).join(" ");
const yE = (hi: number) => H - ((66 - LO) / (hi - LO)) * H;

export default function Lifecycle({ src }: { src: string }) {
  const steps = useMemo(() => [
    { n: "01", t: "You tweet the call", p: "Side, coin, leverage, and a target and stop if you want them. Plain words, any order." },
    { n: "02", t: "The entry locks", p: `Opened at ${src}'s live price that second. Every number is signed into the link and can't be edited later.` },
    { n: "03", t: "The card stays live", p: "PnL moves with the market inside the post. Readers tail it with their own margin, or fade it." },
    { n: "04", t: "The chart settles it", p: `${src} 1-minute candles decide. The bot replies with the result and it goes on the caller's record.` },
  ], [src]);

  const reduced = useMemo(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const [step, setStep] = useState(reduced ? 3 : 0);
  const [auto, setAuto] = useState(!reduced);
  const [paused, setPaused] = useState(false);
  const [round, setRound] = useState(0); // restarts the progress bar

  useEffect(() => {
    if (!auto || paused) return;
    const t = setTimeout(() => { setStep((s) => (s + 1) % steps.length); setRound((r) => r + 1); }, STEP_MS);
    return () => clearTimeout(t);
  }, [auto, paused, step, steps.length]);

  const pick = (i: number) => { setStep(i); setAuto(false); };
  const settled = step >= 3;
  const hi = settled ? 146 : 116;
  const at = (i: number) => (i < step ? "" : i === step ? " pop" : " future");

  return (
    <div className="walk" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <ol className="steps">
        {steps.map((s, i) => (
          <li key={s.n} className={i === step ? "on" : i < step ? "done" : ""}>
            <button type="button" onClick={() => pick(i)} aria-current={i === step ? "step" : undefined}>
              <span className="n">{s.n}</span>
              <span className="tx"><h3>{s.t}</h3><p>{s.p}</p></span>
            </button>
            {i === step && auto && !reduced && <span key={round} className={`bar${paused ? " hold" : ""}`} style={{ animationDuration: `${STEP_MS}ms` }} aria-hidden="true" />}
          </li>
        ))}
      </ol>

      <div className="walk-frame">
        <div className="post" aria-live="polite">
          <div className="post-head"><span className="pdot" />Posted on X <span className="muted">· example, numbers from a past call</span></div>
          <div className="thread">
            <div className={`mini-bubble${at(0)}`}><span className="who">@you</span>@{BOT} long BTC 20x tp 84k sl 79k</div>
            <div className={`mini-bubble bot${at(1)}`}><span className="who">@{BOT}</span>paper LONG BTC 20x, entry 81,905.50<br />TP 84,000 · SL 79,000 · liq 78,220</div>
            {(
              <div className={`mini-card${at(2)}${settled ? " settled" : ""}`}>
                <div className="mc-top"><span className="mc-id"><CoinIcon coin="BTC" size={18} />BTC <span className="side long sm">LONG 20x</span></span><span className={`mc-state${settled ? " hit" : ""}`}>{settled ? "Target hit" : step >= 2 ? "Live" : "Waiting"}</span></div>
                <div className="mc-pnl">{settled ? "+51.1%" : step >= 2 ? "+18.40%" : "0.00%"}</div>
                <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" aria-hidden="true">
                  <line x1="0" y1={yE(hi)} x2={W} y2={yE(hi)} stroke="currentColor" strokeOpacity=".45" strokeDasharray="4 4" />
                  {settled && <line x1="0" y1="2" x2={W} y2="2" stroke="var(--up)" strokeOpacity=".7" strokeDasharray="3 5" />}
                  <polyline points={pts(settled ? DONE : PATH, hi)} fill="none" stroke="var(--up)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
                </svg>
                <div className="mc-btns"><span className="t">Tail long</span><span className="f">Fade short</span></div>
              </div>
            )}
            <div className={`mini-bubble bot result${at(3)}`}><span className="who">@{BOT}</span>✅ TARGET HIT: @you long BTC 20x closed at 84,000 (+51.1%)</div>
          </div>
        </div>
      </div>
    </div>
  );
}
