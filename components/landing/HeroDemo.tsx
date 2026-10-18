"use client";
// The hero: the product, performed. A tweet types itself at today's prices, the bot replies,
// the card pops in and runs live for a while, then it cycles to the next example.
// Levels come from the live price and go through the real parser, so the demo is honest.
import { useEffect, useMemo, useRef, useState } from "react";
import { fetchCandles, fetchMids } from "@/lib/client";
import { useLivePrices } from "@/lib/live";
import { parseCall } from "@/lib/parse";
import { fmtPrice, liqPrice, pnlPct, type Candle, type Position, type Side } from "@/lib/position";
import PositionCard from "../PositionCard";

const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";
const HOST = (process.env.NEXT_PUBLIC_BASE_URL ?? "https://xperp-paper.vercel.app").replace(/^https?:\/\//, "").replace(/\/$/, "");
const EXAMPLES: { coin: string; side: Side; lev: number; by: string }[] = [
  { coin: "BTC", side: 1, lev: 20, by: "you" },
  { coin: "ETH", side: -1, lev: 10, by: "you" },
  { coin: "SOL", side: 1, lev: 5, by: "you" },
];
const COINS = EXAMPLES.map((e) => e.coin);

type Phase = "typing" | "sent" | "reply" | "card";
const HOLD_MS = 9000;

// Price the way a person would type it: 84.3k, 3915, 190.2
function human(n: number): string {
  if (n >= 10_000) return `${(n / 1000).toFixed(1)}k`;
  if (n >= 1000) return n.toFixed(0);
  if (n >= 100) return n.toFixed(1);
  return n.toFixed(2);
}

export default function HeroDemo() {
  const reduced = useMemo(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const { prices } = useLivePrices(COINS);
  const [seed, setSeed] = useState<Record<string, number>>({});
  useEffect(() => { fetchMids(COINS).then(setSeed).catch(() => {}); }, []);
  const mid = (c: string) => prices[c] ?? seed[c] ?? null;

  const [idx, setIdx] = useState(0);
  const [phase, setPhase] = useState<Phase>("typing");
  const [typed, setTyped] = useState(0);
  const [opened, setOpened] = useState<{ pos: Position; text: string } | null>(null);
  const [candles, setCandles] = useState<Record<string, Candle[]>>({});
  const ex = EXAMPLES[idx];
  const px = mid(ex.coin);

  // The demo call is "opened" against a candle from about half an hour ago, so the card that pops
  // in has actually moved. Entry and levels come from that candle; the tweet is written from them.
  const BACK = 30;
  const entryFor = (coin: string): { e: number; ts: number } | null => {
    const cs = candles[coin];
    if (cs && cs.length > BACK) { const c = cs[cs.length - 1 - BACK]; return { e: c.c, ts: c.t }; }
    const live = mid(coin);
    return live ? { e: live, ts: Date.now() } : null;
  };
  const [text, setText] = useState("");
  const [entry, setEntry] = useState<{ e: number; ts: number } | null>(null);
  const first = useRef(true);
  useEffect(() => {
    if (phase !== "typing" || text) return;
    // First paint: wait briefly for candles so the first card shows a move; later cycles don't wait.
    const ready = candles[ex.coin]?.length || !first.current || candleWait.current;
    if (!ready) return;
    const en = entryFor(ex.coin);
    if (!en) return;
    const tp = en.e * (1 + ex.side * 0.05), sl = en.e * (1 - ex.side * 0.025);
    const t = `@${BOT} ${ex.side === 1 ? "long" : "short"} ${ex.coin} ${ex.lev}x tp ${human(tp)} sl ${human(sl)}`;
    setEntry(en); setText(t);
    if (first.current) {
      // No typing on first paint: show the finished thread and the live card at once.
      first.current = false;
      const r = parseCall(t);
      if (!("error" in r)) setOpened({ pos: { v: 1, c: r.coin, s: r.side, l: r.leverage, m: 100, e: en.e, t: r.tp, x: r.sl, ts: en.ts, by: ex.by, src: "x", n: `demo-${idx}` }, text: t });
      setTyped(t.length); setPhase("card");
    }
  }, [phase, text, px, ex, candles]); // eslint-disable-line react-hooks/exhaustive-deps
  // If candles never arrive (offline), stop waiting after 2.5s.
  const candleWait = useRef(false);
  useEffect(() => { const id = setTimeout(() => { candleWait.current = true; setSeed((s) => ({ ...s })); }, 2500); return () => clearTimeout(id); }, []);

  // Candles for the coins we show, refreshed while visible.
  useEffect(() => {
    let alive = true;
    const load = () => Promise.all(COINS.map((c) => fetchCandles(c, Date.now() - 90 * 60_000, "1m").then((cs) => [c, cs] as const).catch(() => [c, []] as const)))
      .then((rows) => { if (alive) setCandles(Object.fromEntries(rows)); });
    load();
    const id = setInterval(load, 45_000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  // The loop. Each phase schedules the next; a change of idx restarts at "typing".
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!text) return;
    const later = (ms: number, fn: () => void) => { timer.current = setTimeout(fn, reduced ? 0 : ms); };
    if (phase === "typing") {
      if (reduced) { setTyped(text.length); setPhase("sent"); return; }
      if (typed < text.length) { later(28 + Math.random() * 40, () => setTyped((t) => t + 1)); }
      else later(500, () => setPhase("sent"));
    } else if (phase === "sent") {
      later(700, () => setPhase("reply"));
    } else if (phase === "reply") {
      // "Open" the position exactly as the API would: parse the tweet, lock the entry.
      const r = parseCall(text);
      const en = entry ?? entryFor(ex.coin);
      if (!("error" in r) && en) {
        const pos: Position = { v: 1, c: r.coin, s: r.side, l: r.leverage, m: 100, e: en.e, t: r.tp, x: r.sl, ts: en.ts, by: ex.by, src: "x", n: `demo-${idx}` };
        setOpened({ pos, text });
      }
      later(900, () => setPhase("card"));
    } else if (phase === "card") {
      later(HOLD_MS, () => { setOpened(null); setTyped(0); setText(""); setEntry(null); setIdx((i) => (i + 1) % EXAMPLES.length); setPhase("typing"); });
    }
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [phase, typed, text, reduced]); // eslint-disable-line react-hooks/exhaustive-deps

  const pos = opened?.pos ?? null;
  const livePx = pos ? mid(pos.c) : null;
  const pct = pos && livePx ? pnlPct(pos, livePx) : 0;
  const tone = pos ? (Math.abs(pct) < 0.01 ? "idle" : pct >= 0 ? "win" : "loss") : "idle";
  const liq = pos ? liqPrice(pos) : 0;

  return (
    <div className={`stage ${phase}`} data-tone={tone}>
      <div className="thread" aria-live="off">
        <div className="bubble you">
          <span className="av">{ex.by.slice(0, 2).toUpperCase()}</span>
          <div className="bb">
            <span className="who">@{ex.by}</span>
            <p className="tw">{text ? text.slice(0, typed) : "…"}{phase === "typing" && <span className="caret" aria-hidden="true" />}</p>
          </div>
        </div>
        {(phase === "reply" || phase === "card") && pos && (
          <div className="bubble bot pop">
            <span className="av bot">x</span>
            <div className="bb">
              <span className="who">@{BOT}</span>
              <p className="tw">
                @{pos.by} paper {pos.s === 1 ? "LONG" : "SHORT"} {pos.c} {pos.l}x · entry {fmtPrice(pos.e)}<br />
                TP {pos.t ? fmtPrice(pos.t) : "none"} · SL {pos.x ? fmtPrice(pos.x) : "none"} · liq {fmtPrice(liq)}<br />
                <span className="link">{HOST}/p/…</span>
              </p>
            </div>
          </div>
        )}
      </div>
      <div className="stage-card">
        {phase === "card" && pos
          ? <div className="pop" key={pos.n}><PositionCard position={pos} draft={{ candles: candles[pos.c] ?? [], price: livePx, chartHeight: 120 }} /></div>
          : <div className="card ghostcard" aria-hidden="true"><span className="muted">{phase === "typing" ? "The bot is watching for a mention…" : phase === "sent" ? "Reading the tweet…" : "Opening at the live price…"}</span></div>}
      </div>
    </div>
  );
}
