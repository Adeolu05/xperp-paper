"use client";
// The trade page: compose a call on the left, see the exact card X will show on the right.
// Real money (the default once Privy is set up) opens the trade on Jupiter from the user's wallet, then makes the
// card from the landed transaction. Paper makes the card only.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MarketStat } from "@/lib/markets";
import { useLivePrices } from "@/lib/live";
import { fetchCandles, fetchMarkets } from "@/lib/client";
import { checkDraft, fmtPct, fmtPrice, isYolo, leverageSteps, liqPrice, maxLeverage, pnlUsd, priceForReturn, sideName, THEMES, normalizeTheme, type Candle, type CardTheme, type Position, type Side } from "@/lib/position";
import { parseCall } from "@/lib/parse";
import PositionCard from "./PositionCard";
import CoinIcon from "./CoinIcon";
import CallsTable, { rememberCall } from "./CallsTable";
import RealTicket, { type RealAction, type RealOpened } from "./real/RealTicket";
import { realReady } from "@/lib/realflags";
import { JUP_COINS } from "@/lib/jup/markets";

const TIMEFRAMES: [string, number][] = [["1m", 60], ["5m", 300], ["15m", 900], ["1h", 3600], ["4h", 14400], ["1d", 86400]];
const LEV_PRESETS = [5, 10, 20, 50, 100, 250]; // plus the market's max; one row on a phone
const MARGIN_PRESETS = [50, 100, 500, 1000];
const REAL_MARGIN_PRESETS = [5, 10, 25, 100]; // $5 is Jupiter YOLO's smallest, $10 Jupiter Perps'
const PERPS_FEE = 0.0006; // Jupiter Perps: 0.06% of size to open, the same to close, plus hourly borrow
const REAL_COINS: readonly string[] = JUP_COINS;
type Mode = "real" | "paper";


export default function Terminal() {
  const [markets, setMarkets] = useState<MarketStat[]>([]);
  const [coin, setCoin] = useState("BTC");
  const [mids, setMids] = useState<Record<string, number>>({});
  const [tf, setTf] = useState("5m");
  const [candles, setCandles] = useState<Candle[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const pickerRef = useRef<HTMLDivElement>(null);

  // Order ticket state
  const [side, setSide] = useState<Side>(1);
  const [lev, setLev] = useState(10);
  const canReal = realReady();
  const [mode, setModeState] = useState<Mode>(canReal ? "real" : "paper");
  useEffect(() => { try { if (canReal && localStorage.getItem("xperp:mode") === "paper") setModeState("paper"); } catch {} }, [canReal]);
  const real = mode === "real";
  const [margins, setMargins] = useState<Record<Mode, string>>({ real: "10", paper: "100" });
  const margin = margins[mode];
  const setMargin = (v: string) => setMargins((m) => ({ ...m, [mode]: v }));
  const [realAct, setRealAct] = useState<RealAction | null>(null);
  const onHandle = useCallback((h: string) => setBy((b) => b || h), []);
  const [tp, setTp] = useState("");
  const [sl, setSl] = useState("");
  const [by, setBy] = useState("");
  const [quick, setQuick] = useState("");
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false); // warnings stay quiet until the user has done something
  const [err, setErr] = useState<string | null>(null);
  const [opened, setOpened] = useState<{ url: string; id: string | null; token: string; position: Position } | null>(null);
  const previewRef = useRef<HTMLElement>(null);
  const [copied, setCopied] = useState(false);
  const [feedKey, setFeedKey] = useState(0);
  const [tail, setTail] = useState<{ ref: string; by?: string; coin: string; fade: boolean } | null>(null);
  const [theme, setTheme] = useState<CardTheme>("dark");
  useEffect(() => { try { const t = normalizeTheme(localStorage.getItem("xperp:theme")); if (t) setTheme(t); } catch {} }, []);
  const pickTheme = (t: CardTheme) => { setTheme(t); try { localStorage.setItem("xperp:theme", t); } catch {} };

  // Tail mode: /trade?tail=<ref> copies that call's setup. /trade?fade=<ref> takes the other side:
  // opposite direction, with the caller's stop as your target and their target as your stop.
  useEffect(() => {
    const q0 = new URLSearchParams(window.location.search);
    const pre = q0.get("q"); // from the landing page's "try it" box
    if (pre) setQuick(pre.slice(0, 200));
    const fade = q0.has("fade");
    const ref = q0.get("tail") ?? q0.get("fade");
    if (!ref) return;
    fetch(`/api/positions/${encodeURIComponent(ref)}`).then((r) => r.json()).then((j) => {
      if (!j.position) return;
      const q = j.position;
      setCoin(q.c); setLev(q.l);
      if (fade) { setSide(q.s === 1 ? -1 : 1); setTp(q.x ? String(q.x) : ""); setSl(q.t ? String(q.t) : ""); }
      else { setSide(q.s); setTp(q.t ? String(q.t) : ""); setSl(q.x ? String(q.x) : ""); }
      setTail({ ref, by: q.by, coin: q.c, fade });
    }).catch(() => {});
  }, []);

  // Market stats every 15s; mids over the shared live feed.
  useEffect(() => {
    const load = () => fetchMarkets().then(setMarkets).catch(() => {});
    load();
    const id = setInterval(load, 15_000);
    return () => clearInterval(id);
  }, []);
  const { prices: livePrices, feed } = useLivePrices(coin ? [coin, ...markets.slice(0, 40).map((m) => m.coin)] : []);
  useEffect(() => { if (Object.keys(livePrices).length) setMids((prev) => ({ ...prev, ...livePrices })); }, [livePrices]);

  // Candles for the selected market + timeframe (≈150 bars). The card shapes the forming one from live
  // ticks; this reload every 20s only brings the history back in line with the server.
  useEffect(() => {
    let alive = true;
    const sec = TIMEFRAMES.find((t) => t[0] === tf)![1];
    const load = () => fetchCandles(coin, Date.now() - sec * 1000 * 150, tf).then((c) => { if (alive) setCandles(c); }).catch(() => {});
    setCandles([]); load();
    const id = setInterval(load, 20_000);
    return () => { alive = false; clearInterval(id); };
  }, [coin, tf]);

  // Close the market picker on outside click / Esc.
  useEffect(() => {
    if (!pickerOpen) return;
    const onDoc = (e: MouseEvent) => { if (!pickerRef.current?.contains(e.target as Node)) setPickerOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPickerOpen(false); };
    document.addEventListener("mousedown", onDoc); document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [pickerOpen]);

  const stat = markets.find((m) => m.coin === coin);
  const price = mids[coin] ?? stat?.mark ?? 0;
  // Jupiter Perps needs more than 1.1x.
  const steps = useMemo(() => leverageSteps(coin).filter((s) => !real || s >= 2), [coin, real]);
  const maxLev = steps[steps.length - 1];
  // Snap a leverage the market doesn't allow (over the cap, or between Perps and YOLO) down to the nearest one it does.
  useEffect(() => { if (lev > maxLev || (Number.isInteger(lev) && !steps.includes(lev))) setLev(steps.filter((s) => s <= lev).pop() ?? steps[0]); }, [steps, maxLev, lev]);
  const levIdx = Math.max(0, steps.findIndex((s) => s >= lev));
  const levPresets = [...LEV_PRESETS.filter((p) => p < maxLev && steps.includes(p)), maxLev];

  const marginNum = Number(margin) || 0;
  const realCoin = REAL_COINS.includes(coin);
  const noTpSl = real && isYolo({ l: lev }); // Jupiter YOLO has no target or stop
  const draft = { coin, side, leverage: lev, margin: marginNum, tp: tp && !noTpSl ? Number(tp) : null, sl: sl && !noTpSl ? Number(sl) : null };
  const check = useMemo(() => (price ? checkDraft(draft, price) : { errors: [], warnings: [] }), [coin, side, lev, margin, tp, sl, price, noTpSl]); // eslint-disable-line react-hooks/exhaustive-deps
  const liq = price ? liqPrice({ s: side, e: price, l: lev }) : 0;
  const fake = { s: side, e: price || 1, l: lev, m: marginNum };
  const tpUsd = draft.tp && price ? pnlUsd(fake, draft.tp) : null;
  const slUsd = draft.sl && price ? pnlUsd(fake, draft.sl) : null;
  const rr = tpUsd != null && slUsd != null && slUsd < 0 ? tpUsd / -slUsd : null;

  // A return on margin as a price at the current entry. YOLO pays on a curve, so it can't be a straight line,
  // and at 1,000x a cent on SOL is several percent of return, so it keeps 8 digits.
  const pxFor = (pct: number, s: Side = side, l: number = lev, e: number = price) => {
    const px = e ? priceForReturn({ s, e, l }, pct) : null;
    return px == null ? null : String(+px.toPrecision(8));
  };
  const setTpPct = (pct: number) => { const px = pxFor(pct); if (px) setTp(px); };
  const setSlPct = (pct: number) => { const px = pxFor(-pct); if (px) setSl(px); };

  // The tweet-style line parses as you type. Valid parts flow into the fields at once;
  // leverage only when it's actually written (the parser defaults to 1x otherwise).
  const parsed = useMemo(() => (quick.trim() ? parseCall(quick, { markets: markets.map((m) => m.coin) }) : null), [quick, markets]);
  // Only fields whose parsed value actually changed are written, so editing the form by hand
  // isn't undone by the next keystroke in the text line.
  const lastApplied = useRef<{ coin?: string; side?: Side; lev?: number; tp?: string | null; sl?: string | null }>({});
  // Runs again once the parsed market has a price, so "tp 3x" typed (or linked) before prices load still lands.
  const parsedPx = parsed && !("error" in parsed) ? mids[parsed.coin] ?? 0 : 0;
  useEffect(() => {
    if (!parsed || "error" in parsed) return;
    const la = lastApplied.current;
    if (parsed.coin !== la.coin) setCoin(parsed.coin);
    if (parsed.side !== la.side) setSide(parsed.side);
    const hasLev = /\d\s*x\b|\bx\s*\d/i.test(quick);
    const lv = hasLev ? Math.min(maxLeverage(parsed.coin), Math.max(1, parsed.leverage)) : undefined;
    if (lv != null && lv !== la.lev) setLev(lv);
    // "tp 3x" / "sl 50%" become prices at the current entry.
    const tpv = parsed.tpPct != null ? pxFor(parsed.tpPct, parsed.side, lv ?? lev, parsedPx) : parsed.tp ? String(parsed.tp) : null;
    const slv = parsed.slPct != null ? pxFor(parsed.slPct, parsed.side, lv ?? lev, parsedPx) : parsed.sl ? String(parsed.sl) : null;
    if (tpv && tpv !== la.tp) setTp(tpv);
    if (slv && slv !== la.sl) setSl(slv);
    lastApplied.current = { coin: parsed.coin, side: parsed.side, lev: lv ?? la.lev, tp: tpv, sl: slv };
  }, [parsed, parsedPx > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  // Preview entry: frozen when the market changes, so the preview PnL moves like a real card.
  const [previewEntry, setPreviewEntry] = useState<{ coin: string; e: number; ts: number } | null>(null);
  const livePx = mids[coin];
  useEffect(() => { if (livePx && previewEntry?.coin !== coin) setPreviewEntry({ coin, e: livePx, ts: Date.now() }); }, [livePx, coin, previewEntry]);
  const previewPos: Position | null = previewEntry && previewEntry.coin === coin ? {
    v: 1, c: coin, s: side, l: lev, m: marginNum || 100, e: previewEntry.e, t: draft.tp, x: draft.sl, ts: previewEntry.ts,
    by: by || undefined, src: "web", th: theme, n: "preview", rx: real ? "preview" : undefined, // rx only labels the draft "real"
  } : null;

  // Makes the card. A real one carries the landed Jupiter transaction, which the server checks against the
  // signed-in user's wallets. Returns an error to show, or null.
  async function createCall(real?: RealOpened): Promise<string | null> {
    setTouched(true);
    setErr(null); setOpened(null); setCopied(false);
    const o = real ?? { coin, side, leverage: lev, margin: marginNum, tp: draft.tp, sl: draft.sl };
    try {
      const res = await fetch("/api/positions", { method: "POST", headers: { "content-type": "application/json", ...(real?.auth ? { authorization: `Bearer ${real.auth}` } : {}) },
        body: JSON.stringify({ coin: o.coin, side: o.side === 1 ? "long" : "short", leverage: o.leverage, margin: o.margin, tp: o.tp, sl: o.sl, by: by || undefined, tail: tail?.ref, fade: tail?.fade || undefined, theme, real: real?.txid }) });
      const j = await res.json();
      if (!res.ok) return j.error ?? "Something went wrong.";
      setOpened({ url: j.url, id: j.id, token: j.token, position: j.position });
      rememberCall({ ref: j.id ?? j.token, url: j.url, position: j.position, token: j.token });
      setFeedKey((k) => k + 1);
      // The preview becomes the real card; bring it into view (it's below the form on phones).
      requestAnimationFrame(() => previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
      return null;
    } catch { return "Network error. Try again."; }
  }
  async function open() {
    setBusy(true);
    const e = await createCall();
    if (e) setErr(e);
    setBusy(false);
  }
  async function copy(t: string) { try { await navigator.clipboard.writeText(t); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {} }
  const BOT_HANDLE = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";
  const tweetText = opened ? `${sideName(opened.position.s)} ${opened.position.c} ${opened.position.l}x from ${fmtPrice(opened.position.e)}${opened.position.t ? `, target ${fmtPrice(opened.position.t)}` : ""}${opened.position.x ? `, stop ${fmtPrice(opened.position.x)}` : ""}. ${opened.position.rx ? "Real money on Jupiter" : "Paper call"} via @${BOT_HANDLE}, live PnL:` : "";
  const tweetHref = opened ? `https://twitter.com/intent/tweet?text=${encodeURIComponent(tweetText)}&url=${encodeURIComponent(opened.url)}` : "#";
  const reset = useCallback(() => { setOpened(null); setErr(null); setCopied(false); setPreviewEntry(null); }, []);
  const setMode = (m: Mode) => { setModeState(m); reset(); try { localStorage.setItem("xperp:mode", m); } catch {} };

  const filtered = markets.filter((m) => (!real || REAL_COINS.includes(m.coin)) && m.coin.toLowerCase().includes(search.toLowerCase())).slice(0, 40);
  const canOpen = !busy && !!price && check.errors.length === 0 && (!real || realCoin);
  const warnings = noTpSl ? check.warnings.filter((w) => w !== "No stop loss set.") : check.warnings;
  const sideWord = side === 1 ? "long" : "short";
  const openLabel = busy ? "Opening…" : `Open ${sideWord} ${coin} ${lev}x`;

  const openBtn = (extra = "") => opened
    ? <button type="button" className={`btn open ghost ${extra}`} onClick={reset}>Open another call</button>
    : <button type="button" className={`btn open side-${sideWord} ${extra}`} disabled={!canOpen} onClick={open}>{openLabel}</button>;

  return (
    <div className="term">
      <div className="tgrid">
        {/* ── Compose ── */}
        <section className="compose" aria-label="Compose a call">
          {tail && (
            <div className="tailbanner">
              <span>{tail.fade ? "Fading" : "Tailing"} {tail.by ? `@${tail.by}'s` : "a"} {tail.coin} call. {tail.fade ? "Opposite side, their stop is your target." : "Same setup, your margin."}</span>
              <button type="button" onClick={() => { setTail(null); history.replaceState(null, "", "/trade"); }} aria-label={tail.fade ? "Stop fading" : "Stop tailing"}>✕</button>
            </div>
          )}

          {canReal && (
            <div className="seg mode" role="group" aria-label="Money">
              <button type="button" aria-pressed={real} onClick={() => setMode("real")}>Real money</button>
              <button type="button" aria-pressed={!real} onClick={() => setMode("paper")}>Paper</button>
            </div>
          )}

          <div className="callbox">
            <label htmlFor="quick" className="muted" style={{ fontSize: 12 }}>Type it the way you'd tweet it</label>
            <input id="quick" className="bigin" placeholder={`long ${coin} 20x tp … sl …`} value={quick} onChange={(e) => setQuick(e.target.value)} autoComplete="off" spellCheck={false} />
            <div className={`reads${parsed && "error" in parsed ? " bad" : ""}`} aria-live="polite">
              {!parsed ? <>Or set it up below. The bot reads the same words: <b>@xPerpBot long BTC 20x tp 90k sl 75k</b></> :
                "error" in parsed ? parsed.error :
                <>Reads as <b>{sideWord} {coin} {lev}x</b>{draft.tp ? <> · target <b>{fmtPrice(draft.tp)}</b></> : null}{draft.sl ? <> · stop <b>{fmtPrice(draft.sl)}</b></> : null}</>}
            </div>
          </div>

          <div className="seg" role="group" aria-label="Side">
            <button type="button" className="long" aria-pressed={side === 1} onClick={() => setSide(1)}>Long</button>
            <button type="button" className="short" aria-pressed={side === -1} onClick={() => setSide(-1)}>Short</button>
          </div>

          <div className="mpick" ref={pickerRef}>
            <button type="button" className="mbtn" onClick={() => setPickerOpen((o) => !o)} aria-expanded={pickerOpen} aria-haspopup="listbox" aria-label={`Market: ${coin}`}>
              <CoinIcon coin={coin} size={30} />
              <span><span className="mname">{coin}-USD</span><span className="mtag">Perp · up to {maxLev}x</span></span>
              <span className="mnum">
                <span className="mprice">{price ? fmtPrice(price) : "…"}</span>
                <span className={`mchg ${(stat?.change24h ?? 0) >= 0 ? "up" : "down"}`}>{stat?.change24h != null ? `${fmtPct(stat.change24h * 100)} today` : " "}</span>
              </span>
            </button>
            {pickerOpen && (
              <div className="mmenu" role="listbox">
                <input autoFocus className="msearch" placeholder="Search markets" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search markets" />
                <div className="mhead"><span>Market</span><span>Price</span><span>24h</span></div>
                <div className="mlist">
                  {filtered.map((m) => (
                    <button type="button" key={m.coin} role="option" aria-selected={m.coin === coin} className="mrow" onClick={() => { setCoin(m.coin); setPickerOpen(false); setSearch(""); }}>
                      <span className="mcoin"><CoinIcon coin={m.coin} size={18} />{m.coin}</span>
                      <span className="mono">{fmtPrice(mids[m.coin] ?? m.mark)}</span>
                      <span className={`mono ${(m.change24h ?? 0) >= 0 ? "up" : "down"}`}>{m.change24h != null ? fmtPct(m.change24h * 100) : "-"}</span>
                    </button>
                  ))}
                  {filtered.length === 0 && <div className="empty">No market called “{search}”.</div>}
                </div>
              </div>
            )}
          </div>

          <div className="field">
            <div className="lblrow"><label htmlFor="lev">Leverage</label><span className="num">{isYolo({ l: lev }) ? "YOLO " : ""}{lev}x</span></div>
            <input id="lev" type="range" min={0} max={steps.length - 1} step={1} value={levIdx} onChange={(e) => setLev(steps[Number(e.target.value)])} />
            <div className="presets">{levPresets.map((p) => <button key={p} type="button" aria-pressed={lev === p} onClick={() => setLev(p)}>{p}x</button>)}</div>
          </div>

          {!noTpSl && <div className="row2">
            <div className="field">
              <div className="lblrow"><label htmlFor="tp">Target</label>{tpUsd != null && <span className="num up">+${tpUsd.toFixed(0)}</span>}</div>
              <input id="tp" inputMode="decimal" placeholder="price" value={tp} onChange={(e) => setTp(e.target.value)} />
              <div className="presets">{[25, 50, 100].map((p) => <button key={p} type="button" onClick={() => setTpPct(p)}>+{p}%</button>)}</div>
            </div>
            <div className="field">
              <div className="lblrow"><label htmlFor="sl">Stop</label>{slUsd != null && <span className="num down">-${Math.abs(slUsd).toFixed(0)}</span>}</div>
              <input id="sl" inputMode="decimal" placeholder="price" value={sl} onChange={(e) => setSl(e.target.value)} />
              <div className="presets">{[10, 25, 50].map((p) => <button key={p} type="button" onClick={() => setSlPct(p)}>-{p}%</button>)}</div>
            </div>
          </div>}

          <div className="row2 stack">
            <div className="field">
              <div className="lblrow"><label htmlFor="margin">{real ? "Margin, USD" : "Margin, paper USD"}</label><span className="num muted">size ${(marginNum * lev).toLocaleString("en-US")}</span></div>
              <input id="margin" inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} />
              <div className="presets">{(real ? REAL_MARGIN_PRESETS : MARGIN_PRESETS).map((p) => <button key={p} type="button" aria-pressed={marginNum === p} onClick={() => setMargin(String(p))}>{p >= 1000 ? `$${p / 1000}k` : `$${p}`}</button>)}</div>
            </div>
            <div className="field">
              <label htmlFor="by">Your handle</label>
              <input id="by" placeholder="shown on the card" value={by} onChange={(e) => setBy(e.target.value.replace(/^@/, ""))} />
            </div>
          </div>

          <div className="field">
            <label>Card style</label>
            <div className="themes" role="group" aria-label="Card style">
              {THEMES.map((t) => (
                <button key={t.id} type="button" className="theme-opt" aria-pressed={theme === t.id} onClick={() => pickTheme(t.id)}>
                  <span className={`sw ${t.id}`} /><b>{t.name}</b><small>{t.blurb}</small>
                </button>
              ))}
            </div>
          </div>

          <dl className="summary">
            <div><dt>Entry</dt><dd>{price ? fmtPrice(price) : "…"}</dd></div>
            <div><dt>{real ? "Liquidation, about" : "Liquidation"}</dt><dd className="down">{liq ? fmtPrice(liq) : "…"}</dd></div>
            <div><dt>Risk to reward</dt><dd>{rr != null ? `1 : ${rr.toFixed(2)}` : "-"}</dd></div>
            <div><dt>Fees</dt><dd className="muted">{!real ? "none, it's paper" : noTpSl ? "2% of a win" : `$${(marginNum * lev * PERPS_FEE).toFixed(2)} to open, same to close, plus borrow`}</dd></div>
          </dl>

          {check.errors.map((e) => <div key={e} className="note err">{e}</div>)}
          {real && !realCoin && <div className="note warn">Real money goes through Jupiter, which has SOL, ETH and BTC. Pick one of those, or switch to Paper.</div>}
          {warnings.map((w) => <div key={w} className={`note${touched || tp || sl || quick ? " warn" : ""}`}>{w}</div>)}
          {err && <div className="note err">{err}</div>}

          {real
            ? <RealTicket coin={coin} side={side} leverage={lev} margin={marginNum} tp={draft.tp} sl={draft.sl} canOpen={canOpen}
                tailRef={tail?.ref} opened={!!opened} onOpened={createCall} onReset={reset} onAction={setRealAct} onHandle={onHandle} />
            : openBtn()}

        </section>

        {/* ── Live preview ── */}
        <section className="preview" aria-label="Card preview" ref={previewRef}>
          {opened ? (
            <>
              <div className="pvbar"><span className="pvtitle"><b>Opened at {fmtPrice(opened.position.e)}.</b> {opened.position.rx ? "Your Jupiter position is listed under the trade form, with Close." : "The link is signed, so nobody can edit the numbers."}</span></div>
              <PositionCard key={opened.id ?? opened.token} position={opened.position} shareRef={opened.id ?? opened.token} />
              <div className="opened" role="status">
                <input readOnly value={opened.url} onFocus={(e) => e.currentTarget.select()} aria-label="Share link" />
                <div className="actions">
                  <a className="btn sm" href={tweetHref} target="_blank" rel="noreferrer">Post on X</a>
                  <button type="button" className="btn ghost sm" onClick={() => copy(opened.url)}>{copied ? "Copied" : "Copy link"}</button>
                  <a className="btn ghost sm" href={opened.url}>Open the card page</a>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="pvbar">
                <span className="pvtitle"><b>Preview</b> · the card as it will appear · {feed === "off" ? "connecting" : "live"}</span>
                <div className="tfs" role="tablist" aria-label="Chart timeframe">
                  {TIMEFRAMES.map(([k]) => <button key={k} type="button" role="tab" aria-selected={tf === k} className="tf" onClick={() => setTf(k)}>{k}</button>)}
                </div>
              </div>
              {previewPos
                ? <PositionCard key={`${coin}-${theme}`} position={previewPos} draft={{ candles, price: price || null }} />
                : <div className="card" style={{ minHeight: 520, display: "grid", placeItems: "center" }}><span className="muted">Waiting for the {coin} price…</span></div>}
            </>
          )}
          <dl className="mstats">
            <div><dt>24h high</dt><dd>{!stat ? "…" : stat.high24h != null ? fmtPrice(stat.high24h) : "-"}</dd></div>
            <div><dt>24h low</dt><dd>{!stat ? "…" : stat.low24h != null ? fmtPrice(stat.low24h) : "-"}</dd></div>
            <div><dt>Max leverage</dt><dd>{maxLev}x</dd></div>
          </dl>
        </section>
      </div>

      <CallsTable key={feedKey} mids={mids} />

      <div className="stickybar">
        <div className="sum"><b>{coin} {sideWord} {lev}x</b><span>entry {price ? fmtPrice(price) : "…"} · liq {liq ? fmtPrice(liq) : "…"}{draft.tp ? ` · target ${fmtPrice(draft.tp)}` : ""}{draft.sl ? ` · stop ${fmtPrice(draft.sl)}` : ""}</span></div>
        {!real ? openBtn("sticky")
          : realAct && <button type="button" className={`btn open sticky ${realAct.tone}`} disabled={realAct.disabled} onClick={realAct.run}>{realAct.label}</button>}
      </div>
    </div>
  );
}
