"use client";
// Live position card. Used on the full page and inside the X embed.
// Live price from our /api/stream (Pyth via MagicBlock); 1-minute candles that keep forming from the ticks.
import { useEffect, useMemo, useRef, useState } from "react";
import { fetchCandles as getCandles } from "@/lib/client";
import { useLivePrices, useTween } from "@/lib/live";
import {
  feesUsd, fmtAgo, fmtPct, fmtPrice, fmtUsd, liqPrice, liveOutcome, pnlPct, pnlUsd, resolveOutcome, sideName,
  normalizeTheme, sizePerMargin, STATUS_LABEL, type Candle, type Outcome, type Position,
} from "@/lib/position";
import PriceChart from "./PriceChart";
import CoinIcon from "./CoinIcon";
import { asciiField } from "@/lib/ascii";

const MIN = 60_000;
const EMBED_BARS = 45; // ~45 minutes of 1m candles inside the X card

export interface Draft { candles: Candle[]; price: number | null; chartHeight?: number; live?: boolean }

/** `draft` turns the card into the live preview on the trade page: candles and price come from
 *  the parent, nothing is fetched, no actions. Everything else renders exactly as it will on X.
 *  `draft.live` is the landing's demo call: it reads as an open call, and Tail leads to the trade page. */
export default function PositionCard({ position: p, embed = false, pageUrl, shareRef, draft, tails = 0, settled }: { position: Position; embed?: boolean; pageUrl?: string; shareRef?: string; draft?: Draft; tails?: number; settled?: Outcome | null }) {
  const [price, setPrice] = useState<number | null>(null);
  const [flash, setFlash] = useState<"up" | "down" | "">("");
  const [outcome, setOutcome] = useState<Outcome>(settled && settled.status !== "open" ? settled : { status: "open" });
  const [now, setNow] = useState(() => Date.now());
  const [candles, setCandles] = useState<Candle[]>([]);
  const lastPrice = useRef<number | null>(null);

  // 1) History: outcome since open + chart seed. Full history for the outcome check,
  //    1m candles for the chart (last ~45 bars in the embed, since-open-with-context on the page).
  useEffect(() => {
    if (draft) return;
    let alive = true;
    const load = async () => {
      try {
        const [hist, bars] = await Promise.all([
          getCandles(p.c, p.ts),
          getCandles(p.c, embed ? Date.now() - EMBED_BARS * MIN : Math.min(p.ts, Date.now() - 60 * MIN), embed ? "1m" : undefined),
        ]);
        if (!alive) return;
        setOutcome((o) => (o.status === "open" ? resolveOutcome(p, hist) : o));
        setCandles(bars);
        // Seed the mark from the newest candle so PnL shows at once; the live feed takes over on its first tick.
        const seed = (bars.length ? bars : hist).at(-1)?.c;
        if (seed) setPrice((cur) => cur ?? seed);
      } catch {}
    };
    load();
    const id = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(id); };
  }, [p, embed, draft]);

  // A draft's candles come from the parent; take them again whenever it reloads them.
  const draftCandles = draft?.candles;
  useEffect(() => { if (draftCandles) setCandles(draftCandles); }, [draftCandles]);

  // 2) Live price from the shared feed (stream, else polling). Each tick shapes the forming candle,
  //    drafts included, so every chart moves with the price instead of waiting for the next reload.
  const { prices, feed } = useLivePrices(draft ? [] : [p.c]);
  const livePx = draft ? draft.price : prices[p.c] ?? null;
  useEffect(() => {
    if (livePx == null) return;
    const px = livePx, prev = lastPrice.current;
    lastPrice.current = px;
    setPrice(px);
    if (prev != null && px !== prev) { setFlash(px > prev ? "up" : "down"); const t = setTimeout(() => setFlash(""), 350); return () => clearTimeout(t); }
  }, [livePx]);
  useEffect(() => {
    if (livePx == null) return;
    const px = livePx;
    setCandles((cs) => {
      if (!cs.length) return cs;
      const step = cs.length > 1 ? cs[1].t - cs[0].t : MIN;
      const last = cs[cs.length - 1];
      const bucket = Math.floor(Date.now() / step) * step;
      if (bucket > last.t) {
        const next = [...cs, { t: bucket, o: last.c, h: Math.max(last.c, px), l: Math.min(last.c, px), c: px }];
        return embed ? next.slice(-EMBED_BARS) : next;
      }
      const upd = { ...last, c: px, h: Math.max(last.h, px), l: Math.min(last.l, px) };
      return [...cs.slice(0, -1), upd];
    });
  }, [livePx, embed]);
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(clock);
  }, []);

  // 3) Still open and the live price crosses a level → close immediately.
  useEffect(() => {
    if (price == null || outcome.status !== "open") return;
    const o = liveOutcome(p, price);
    if (o.status !== "open") setOutcome(o);
  }, [price, outcome.status, p]);

  const closed = outcome.status !== "open";
  // Borrow builds up while the call runs, which moves PnL and liquidation; a settled call reads as of its close.
  const at = closed && outcome.exitTime ? outcome.exitTime : now;
  const liq = liqPrice(p, at);
  const shownPrice = useTween(price);
  const refPrice = closed ? (outcome.exitPrice as number) : shownPrice;
  const pct = refPrice != null ? pnlPct(p, refPrice, at) : null;
  const usd = refPrice != null ? pnlUsd(p, refPrice, at) : null;
  // What Jupiter would charge: open and close fees on the size, plus borrow so far. The PnL above is already after them.
  const fees = feesUsd(p, at);
  const usd2 = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const lo = p.s === 1 ? (p.x ?? liq) : (p.t ?? p.e * (1 - 1 / p.l));
  const hi = p.s === 1 ? (p.t ?? p.e * (1 + 1 / p.l)) : (p.x ?? liq);
  const markerPct = refPrice == null ? 50 : Math.min(100, Math.max(0, ((refPrice - lo) / (hi - lo)) * 100));
  const preview = !!draft && !draft.live;
  const statusText = preview ? "Preview" : STATUS_LABEL[outcome.status];
  const elapsed = (closed && outcome.exitTime ? outcome.exitTime : now) - p.ts;
  // Tailing is real money, on the card page's tail box.
  const tailHref = draft?.live ? "/trade" : `/p/${encodeURIComponent(shareRef ?? "")}#tail`;
  const actions = (!!shareRef || !!draft?.live) && !closed;

  // Three tones, not two: flat (|pnl| < 0.01%) and "no price yet" are graphite, not green.
  const flat = pct == null || Math.abs(pct) < 0.01;
  const win = (pct ?? 0) >= 0;
  const toneClass = flat ? "flat" : win ? "win" : "loss";
  const side = sideName(p.s);
  const theme = normalizeTheme(p.th) ?? normalizeTheme(process.env.NEXT_PUBLIC_CARD_THEME) ?? "dark";
  const [field, setField] = useState("");
  useEffect(() => { setField(theme === "paper" ? asciiField(embed ? 70 : 96, embed ? 26 : 60, p.ts % 1000, 1).join("\n") : ""); }, [theme, embed, p.ts]);
  const opened = new Date(p.ts).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <article className={`card ${toneClass} ${side}${embed ? " embed" : ""}${draft ? " draft" : ""}`} data-theme={theme} aria-live={draft ? undefined : "polite"}>
      {theme === "paper" && field && <pre className="ascii-bg" aria-hidden="true" suppressHydrationWarning>{field}</pre>}
      <header className="card-head">
        <span className="brandmark"><img src="/brand/mark.svg" alt="" width={20} height={20} />xperp</span>
        <span className="card-chips">
          {p.tl && <span className="tailtag">{p.fd ? "fade" : "tail"}</span>}
          {p.tk && <span className="tailtag" title={`@${p.tk} replied "track" under this post, so it was scored from the moment it went out. Tracked calls don't rank.`}>tracked</span>}
          {p.src === "x"
            ? (p.ref ? <a className="src x" href={p.ref} target="_blank" rel="noreferrer" title="Opened by the bot from this tweet">on X</a> : <span className="src x">on X</span>)
            : <span className="src web" title="Opened on the website with a typed handle. Not verified.">via web</span>}
          <span className={`side ${side}`}><Tri up={p.s === 1} />{p.s === 1 ? "Long" : "Short"} {p.l}x</span>
        </span>
      </header>

      <div className="ident">
        <span className="ident-logo"><CoinIcon coin={p.c} size={embed ? 34 : draft?.chartHeight ? 34 : 64} /></span>
        <div className="ident-text">
          {draft ? <span className="coin">{p.c}</span> : <h1 className="coin">{p.c}</h1>}
          <span className="by">{p.by && <a className="bylink" href={`/u/${p.by}`} target={embed ? "_blank" : undefined} rel="noreferrer"><b>@{p.by}</b></a>} entry <span className="num">{fmtPrice(p.e)}</span>{!embed && <span className="muted"> · {opened}</span>}</span>
        </div>
      </div>

      <div className="pnlbox">
        <span className="pnl-label">{closed ? statusText : "Live PnL"}</span>
        <div className="pnl-row">
          <span className="big">{pct == null ? "-" : fmtPct(pct)}</span>
          {pct != null && !flat && <Arrow up={win} />}
        </div>
        <span className="sub">
          {usd == null ? "waiting for price" : `${fmtUsd(usd)} on $${p.m.toLocaleString("en-US")} ${p.rx ? "real" : "paper"}`}
          {fees && !embed && <> · fees {usd2(fees.total)}</>}
          {!closed && price != null && <> · mark <b className={`mark ${flash ? `flash-${flash}` : ""}`}>{fmtPrice(price)}</b></>}
          {closed && <> · exit {fmtPrice(outcome.exitPrice as number)}</>}
        </span>
      </div>

      <div className="chart-row">
        <PriceChart
          candles={candles}
          live={closed ? null : price}
          levels={{ entry: p.e, tp: p.t, sl: p.x, liq }}
          side={p.s}
          leverage={p.l}
          openTs={p.ts}
          br={p.br}
          exit={closed && outcome.exitPrice && outcome.exitTime ? { price: outcome.exitPrice, time: outcome.exitTime } : null}
          height={embed ? undefined : draft ? draft.chartHeight ?? 260 : 240}
          mode="candles"
          zoom={embed || !!draft}
          minimal={embed}
        />
      </div>

      <div className="levelrow">
        <div><span className="k">Target</span><span className={`v ${p.t ? "up" : "muted"}`}>{p.t ? fmtPrice(p.t) : "none"}</span></div>
        <div><span className="k">Stop</span><span className={`v ${p.x ? "down" : "muted"}`}>{p.x ? fmtPrice(p.x) : "none"}</span></div>
        <div><span className="k">Liq</span><span className="v">{fmtPrice(liq)}</span></div>
        {preview
          ? <div><span className="k">Size</span><span className="v">{usd2(sizePerMargin(p) * p.m)}</span></div>
          : <div><span className="k">{closed ? "Held" : "Open for"}</span><span className="v">{fmtAgo(elapsed)}</span></div>}
      </div>

      <div className="progress" aria-hidden="true"><div className="track"><div className="marker" style={{ left: `${markerPct}%` }} /></div></div>

      <footer className="card-actions">
        {preview && <span className="foot-note">This is the card people see on X. Entry locks at the live price when you open.</span>}
        {actions && <a className={`act tail ${side}`} href={tailHref} target={embed && !draft ? "_blank" : undefined} rel="noreferrer"><Arrow up={p.s === 1} /><span className="lbl">Tail {side} with real money</span></a>}
        {embed && pageUrl && closed && <a className="act ghost" href={pageUrl} target="_blank" rel="noreferrer"><CopyIcon /><span className="lbl">See the full card</span></a>}
        {embed && pageUrl && <a className="cardlink" href={pageUrl} target="_blank" rel="noreferrer" aria-label="Open the live card" />}
        {!embed && !draft && <span className="foot-note">{closed && outcome.exitTime ? `Settled ${new Date(outcome.exitTime).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })} at ${fmtPrice(outcome.exitPrice as number)}` : `${p.rx ? "Real position on Jupiter" : "Paper position"}, ${feed === "off" ? "connecting" : "live"}`}{fees ? ` · Jupiter's fees: ${usd2(fees.open)} to open, ${usd2(fees.close)} to close, ${usd2(fees.borrow)} borrow${closed ? "" : " so far"}` : ""}{tails > 0 ? ` · tailed ${tails}×` : ""}{p.src !== "x" ? " · handle typed on the site, not verified" : ""}</span>}
      </footer>
    </article>
  );
}

function Arrow({ up }: { up: boolean }) {
  return (
    <svg className="arrow" width="1em" height="1em" viewBox="0 0 24 24" aria-hidden="true">
      <path d={up ? "M7 17 L17 7 M9 7 H17 V15" : "M7 7 L17 17 M17 9 V17 H9"} stroke="currentColor" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function Tri({ up }: { up: boolean }) {
  return <svg width="10" height="9" viewBox="0 0 16 14" aria-hidden="true"><path d={up ? "M8 1 L15 13 H1 Z" : "M8 13 L15 1 H1 Z"} fill="currentColor" /></svg>;
}
function CopyIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="3" stroke="currentColor" strokeWidth="2" fill="none" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" stroke="currentColor" strokeWidth="2" fill="none" /></svg>;
}
