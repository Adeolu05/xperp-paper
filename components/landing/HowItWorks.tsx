"use client";
// How it works: one call, start to finish, in three panels that never change size: the tweet, the
// bot's reply under it with the card playing inside (the thread as X shows it), and the full card
// that opens when you tap it. The numbers are live: the call opens on the SOL candle from half an
// hour ago (or the oldest one we have, since candles are our own recording and a fresh server has
// only a few), and every level is worked out the way the bot works it out (targets as returns on
// margin, liquidation from Jupiter's maintenance margin).
import dynamic from "next/dynamic";
import { useEffect, useState, type ReactNode } from "react";
import { fetchCandles } from "@/lib/client";
import { useLivePrices } from "@/lib/live";
import { liqPrice, priceForReturn, type Candle, type Position } from "@/lib/position";

const PositionCard = dynamic(() => import("../PositionCard"), { ssr: false, loading: () => <div className="how-wait" /> });

const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";
const HOST = (process.env.NEXT_PUBLIC_BASE_URL ?? "https://xperp.app").replace(/^https?:\/\//, "").replace(/\/$/, "");
const COIN = "SOL";
const LEV = 20;
const BACK = 30;
// Plain-words calls. The bot's AI reader (lib/llmParse.ts) read each as: long SOL 1x target 150,
// short ETH 20x, long BTC 50x +100% / -25% (checked 2026-10-21).
const EXAMPLES = ["I bet SOL hits 150", "ETH is about to dump, short it 20x", "bullish on BTC, 50x, tp 2x sl 25%"];

// The bot's own number format: two decimals from 100 up, five significant digits below.
const fmt = (n: number) => (n >= 100 ? n.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 }) : n.toLocaleString("en-US", { maximumSignificantDigits: 5 }));
// X's timestamp under a post: "11:42 AM · Oct 21, 2026".
const when = (ts: number) => {
  const d = new Date(ts);
  return `${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })} · ${d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
};

export default function HowItWorks({ src }: { src: string }) {
  const [candles, setCandles] = useState<Candle[]>([]);
  const [loaded, setLoaded] = useState(false);
  const { prices } = useLivePrices([COIN]);
  useEffect(() => {
    let alive = true;
    const load = () => fetchCandles(COIN, Date.now() - 90 * 60_000, "1m").then((cs) => { if (alive) setCandles(cs); }).catch(() => {}).finally(() => { if (alive) setLoaded(true); });
    load();
    const id = setInterval(load, 60_000); // history only: the cards move the forming candle on every tick
    return () => { alive = false; clearInterval(id); };
  }, []);

  // Entry stays on the first candle we picked, so the demo call doesn't re-open every minute.
  // With no history at all it opens at the live price.
  const [entry, setEntry] = useState<{ e: number; ts: number } | null>(null);
  const live = prices[COIN];
  useEffect(() => {
    if (entry || !loaded) return;
    const c = candles[Math.max(0, candles.length - 1 - BACK)];
    if (c) setEntry({ e: c.c, ts: c.t });
    else if (live) setEntry({ e: live, ts: Date.now() });
  }, [candles, entry, loaded, live]);

  const base = entry ? { s: 1 as const, e: entry.e, l: LEV } : null;
  const tp = base ? priceForReturn(base, 200) : null;
  const sl = base ? priceForReturn(base, -50) : null;
  const liq = base ? liqPrice(base, Date.now()) : null;
  const pos: Position | null = entry && tp && sl ? { v: 1, c: COIN, s: 1, l: LEV, m: 100, e: entry.e, t: tp, x: sl, ts: entry.ts, by: "you", src: "x", br: 0, n: "how" } : null;
  const n = (v: number | null) => (v == null ? "…" : fmt(v));
  const time = entry ? when(entry.ts) : "…";
  const mins = entry ? Math.max(1, Math.round((Date.now() - entry.ts) / 60_000)) : BACK;
  const ago = entry ? `${mins}m` : "…";
  const call = <><span className="tw-at">@{BOT}</span> long {COIN} {LEV}x tp 3x sl 50%</>;
  const you = <img src="/how/you.webp" alt="" width={40} height={40} />;
  const price = prices[COIN] ?? candles.at(-1)?.c ?? null;

  return (
    <section className="how" id="how" aria-labelledby="how-h">
      <div className="how-head">
        <h2 id="how-h">How it works</h2>
        <p>One call, start to finish. The numbers are live: this one opened on the {src} price of {COIN} {mins === 1 ? "a minute" : `${mins} minutes`} ago and is still running.</p>
      </div>
      <ol className="how-grid">
        <li>
          <Tweet name="You" handle="you" avatar={you} time={time} replies={1}>{call}</Tweet>
          <h3><span>1</span>You tweet the call</h3>
          <p>Tag the bot and write it the way you'd say it. It reads the coin, the side and the leverage (1x if you leave it out). Target and stop are optional: a price, or a return on margin. tp 3x is +200%, sl 50% loses half.
            <span className="how-ex">{EXAMPLES.map((e) => <code key={e}>@{BOT} {e}</code>)}</span>
          </p>
        </li>
        <li>
          <Tweet name="xPerp" handle={BOT} avatar={<img src="/how/xperp.webp" alt="" width={40} height={40} />} time={time}
            parent={{ name: "You", handle: "you", avatar: you, ago, text: call }}
            player={pos ? <PositionCard position={pos} embed draft={{ candles, price, live: true }} /> : <div className="how-wait" />}>
            paper LONG {COIN} {LEV}x · entry {n(entry?.e ?? null)}<br />
            TP {n(tp)} (+200%) · SL {n(sl)} (-50%) · liq {n(liq)}
          </Tweet>
          <h3><span>2</span>The bot replies with the card</h3>
          <p>Entry is the {src} price the second the bot reads your tweet, and nobody can edit it after. The card plays live inside the reply. It's a paper call until someone tails it.</p>
        </li>
        <li>
          <div className="how-full">
            {pos ? <PositionCard position={pos} draft={{ candles, price, live: true, chartHeight: 180 }} /> : <div className="how-wait" />}
          </div>
          <h3><span>3</span>Tap it for the full card</h3>
          <p>The chart since entry and every level. Tap Tail to copy the setup on Jupiter with your own money: you pick the amount, the rest is the call's. The first {src} price to touch a level settles it (target, stop or liquidation), or it expires after seven days. The bot posts the result and the call goes on the <a href="/leaders">leaderboard</a>.</p>
        </li>
      </ol>
    </section>
  );
}

type Parent = { name: string; handle: string; avatar: ReactNode; ago: string; text: ReactNode };

// A post as X draws it on its own page: the post it answers (if any) joined by the thread line,
// then header, text, timestamp and the action row.
// `player` is a link's card as X plays it under the text (the post's own link is hidden then).
function Tweet({ name, handle, avatar, time, parent, player, replies, children }: { name: string; handle: string; avatar: ReactNode; time: string; parent?: Parent; player?: ReactNode; replies?: number; children: ReactNode }) {
  return (
    <article className="tweet">
      {parent && (
        <div className="tw-parent">
          <span className="tw-av">{parent.avatar}</span>
          <div>
            <p className="tw-pid"><b>{parent.name}</b> <span>@{parent.handle} · {parent.ago}</span></p>
            <p className="tw-ptext">{parent.text}</p>
          </div>
        </div>
      )}
      <header className="tw-head">
        <span className="tw-av">{avatar}</span>
        <span className="tw-id"><b>{name}</b><span>@{handle}</span></span>
        <Icon d="M5 12h.01M12 12h.01M19 12h.01" />
      </header>
      <p className="tw-text">{children}</p>
      {player && <><div className="tw-player">{player}</div><p className="tw-from">From {HOST}</p></>}
      <p className="tw-time">{time}</p>
      <footer className="tw-acts">
        <span><Icon d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />{replies ? <b>{replies}</b> : null}</span>
        <span><Icon d="M7 4 4 7l3 3M4 7h11a3 3 0 0 1 3 3v2M17 20l3-3-3-3M20 17H9a3 3 0 0 1-3-3v-2" /></span>
        <span><Icon d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></span>
        <span><Icon d="M6 3h12v18l-6-4-6 4z" /></span>
        <span><Icon d="M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></span>
      </footer>
    </article>
  );
}

function Icon({ d }: { d: string }) {
  return <svg className="tw-ic" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
