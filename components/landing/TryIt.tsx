"use client";
// Hero "try it": type a tweet, see exactly what the bot reads, carry it to the trade page.
import { useMemo, useState } from "react";
import Link from "next/link";
import { parseCall } from "@/lib/parse";

const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";
const EXAMPLES = [
  `@${BOT} long BTC 20x tp 90k sl 75k`,
  `@${BOT} short $ETH x10 target 3000 stop 3400`,
  `@${BOT} buy sol 5x`,
  `@${BOT} open 50x long on hype tp 60 sl 48`,
];
const k = (n: number) => (n >= 10_000 ? `${+(n / 1000).toFixed(1)}k` : String(+n.toFixed(4)));

export default function TryIt() {
  const [text, setText] = useState(EXAMPLES[0]);
  const r = useMemo(() => (text.trim() ? parseCall(text) : null), [text]);
  const ok = r && !("error" in r);
  return (
    <div className="tryit" id="syntax">
      <label htmlFor="tryit-in" className="tryit-lbl">Try the bot. Type a tweet:</label>
      <div className="tryit-row">
        <input id="tryit-in" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} autoComplete="off" />
        <Link className={`btn sm${ok ? "" : " disabled"}`} aria-disabled={!ok} href={ok ? `/trade?q=${encodeURIComponent(text)}` : "#"}>Open it</Link>
      </div>
      <div className="tryit-read" aria-live="polite">
        {!r ? <span className="muted">Start with long or short, then a coin.</span>
          : "error" in r ? <span className="warnline">{r.error}</span>
          : <>
              <span className="muted">The bot reads</span>
              <span className={`tk ${r.side === 1 ? "long" : "short"}`}>{r.side === 1 ? "LONG" : "SHORT"}</span>
              <span className="tk">{r.coin}</span>
              <span className="tk">{r.leverage}x</span>
              <span className={`tk ${r.tp || r.tpPct ? "" : "dim"}`}>target {r.tpPct ? `+${+r.tpPct.toFixed(1)}%` : r.tp ? k(r.tp) : "none"}</span>
              <span className={`tk ${r.sl || r.slPct ? "" : "dim"}`}>stop {r.slPct ? `${+r.slPct.toFixed(1)}%` : r.sl ? k(r.sl) : "none"}</span>
            </>}
      </div>
      <div className="tryit-ex">
        {EXAMPLES.map((e) => <button key={e} type="button" onClick={() => setText(e)} aria-pressed={text === e}>{e.replace(`@${BOT} `, "")}</button>)}
      </div>
    </div>
  );
}
