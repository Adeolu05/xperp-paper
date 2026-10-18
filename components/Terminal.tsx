"use client";
// The trading terminal: market strip, candlestick chart, order ticket, calls table.
import { useEffect, useMemo, useRef, useState } from "react";
import type { MarketStat } from "@/lib/hl";
import { feedLabel, useLivePrices, useTween } from "@/lib/live";
import { fetchCandles, fetchMarkets } from "@/lib/client";
import { checkDraft, fmtPct, fmtPrice, liqPrice, pnlUsd, THEMES, normalizeTheme, type Candle, type CardTheme, type Side } from "@/lib/position";
import { parseCall } from "@/lib/parse";
import PriceChart from "./PriceChart";
import CoinIcon from "./CoinIcon";
import CallsTable, { rememberCall } from "./CallsTable";

const TIMEFRAMES: [string, number][] = [["1m", 60], ["5m", 300], ["15m", 900], ["1h", 3600], ["4h", 14400], ["1d", 86400]];
const LEV_PRESETS = [2, 5, 10, 20, 50, 100];
const MARGIN_PRESETS = [50, 100, 500, 1000];

const fmtBig = (n: number) => n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n).toLocaleString("en-US")}`;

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
  const [margin, setMargin] = useState("100");
  const [tp, setTp] = useState("");
  const [sl, setSl] = useState("");
  const [by, setBy] = useState("");
  const [quick, setQuick] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [opened, setOpened] = useState<{ url: string; id: string | null; token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [feedKey, setFeedKey] = useState(0);
  const [tail, setTail] = useState<{ ref: string; by?: string; coin: string; fade: boolean } | null>(null);
  const [theme, setTheme] = useState<CardTheme>("dark");
  useEffect(() => { try { const t = normalizeTheme(localStorage.getItem("xperp:theme")); if (t) setTheme(t); } catch {} }, []);
  const pickTheme = (t: CardTheme) => { setTheme(t); try { localStorage.setItem("xperp:theme", t); } catch {} };

  // Tail mode: /?tail=<ref> copies that call's setup. /?fade=<ref> takes the other side:
  // opposite direction, with the caller's stop as your target and their target as your stop.
  useEffect(() => {
    const q0 = new URLSearchParams(window.location.search);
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

  // Market stats every 15s; mids over websocket (poll fallback).
  useEffect(() => {
    const load = () => fetchMarkets().then(setMarkets).catch(() => {});
    load();
    const id = setInterval(load, 15_000);
    return () => clearInterval(id);
  }, []);
  // Live mids for the strip, picker and ticket from the shared feed.
  const { prices: livePrices, feed } = useLivePrices(coin ? [coin, ...markets.slice(0, 40).map((m) => m.coin)] : []);
  useEffect(() => { if (Object.keys(livePrices).length) setMids((prev) => ({ ...prev, ...livePrices })); }, [livePrices]);

  // Candles for the selected market + timeframe (≈150 bars), refreshed every 20s.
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
  const shownPrice = useTween(price || null) ?? 0;
  const maxLev = stat?.maxLeverage ?? 50;
  useEffect(() => { if (lev > maxLev) setLev(maxLev); }, [maxLev, lev]);

  const marginNum = Number(margin) || 0;
  const draft = { coin, side, leverage: lev, margin: marginNum, tp: tp ? Number(tp) : null, sl: sl ? Number(sl) : null };
  const check = useMemo(() => (price ? checkDraft(draft, price) : { errors: [], warnings: [] }), [coin, side, lev, margin, tp, sl, price]); // eslint-disable-line react-hooks/exhaustive-deps
  const liq = price ? liqPrice({ s: side, e: price, l: lev }) : 0;
  const fake = { s: side, e: price || 1, l: lev, m: marginNum };
  const tpUsd = draft.tp && price ? pnlUsd(fake, draft.tp) : null;
  const slUsd = draft.sl && price ? pnlUsd(fake, draft.sl) : null;
  const rr = tpUsd != null && slUsd != null && slUsd < 0 ? tpUsd / -slUsd : null;

  const setTpPct = (pct: number) => { if (!price) return; const move = pct / 100 / lev; setTp(String(+(price * (1 + side * move)).toFixed(price > 100 ? 2 : 5))); };
  const setSlPct = (pct: number) => { if (!price) return; const move = pct / 100 / lev; setSl(String(+(price * (1 - side * move)).toFixed(price > 100 ? 2 : 5))); };

  function applyQuick() {
    const r = parseCall(quick);
    if ("error" in r) { setErr(r.error); return; }
    setErr(null); setCoin(r.coin); setSide(r.side); setLev(Math.min(maxLev, Math.max(1, r.leverage)));
    setTp(r.tp ? String(r.tp) : ""); setSl(r.sl ? String(r.sl) : "");
  }

  async function open() {
    setBusy(true); setErr(null); setOpened(null); setCopied(false);
    try {
      const res = await fetch("/api/positions", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ coin, side: side === 1 ? "long" : "short", leverage: lev, margin: marginNum, tp: tp || null, sl: sl || null, by: by || undefined, tail: tail?.ref, fade: tail?.fade || undefined, theme }) });
      const j = await res.json();
      if (!res.ok) { setErr(j.error ?? "Something went wrong."); return; }
      setOpened({ url: j.url, id: j.id, token: j.token });
      rememberCall({ ref: j.id ?? j.token, url: j.url, position: j.position });
      setFeedKey((k) => k + 1);
    } catch { setErr("Network error. Try again."); } finally { setBusy(false); }
  }
  async function copy(t: string) { try { await navigator.clipboard.writeText(t); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {} }
  const tweetHref = opened ? `https://twitter.com/intent/tweet?text=${encodeURIComponent(`${side === 1 ? "Long" : "Short"} ${coin} ${lev}x${tp ? ` tp ${tp}` : ""}${sl ? ` sl ${sl}` : ""} — paper position, live PnL:`)}&url=${encodeURIComponent(opened.url)}` : "#";

  const filtered = markets.filter((m) => m.coin.toLowerCase().includes(search.toLowerCase())).slice(0, 40);

  return (
    <div className="term">
      {/* Market strip */}
      <header className="mstrip">
        <div className="mpick" ref={pickerRef}>
          <button type="button" className="mbtn" onClick={() => setPickerOpen((o) => !o)} aria-expanded={pickerOpen} aria-haspopup="listbox">
            <CoinIcon coin={coin} size={26} />
            <span className="mname">{coin}-USD</span>
            <span className="mtag">PERP · {maxLev}x</span>
            <span className="chev">▾</span>
          </button>
          {pickerOpen && (
            <div className="mmenu" role="listbox">
              <input autoFocus className="msearch" placeholder="Search markets" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search markets" />
              <div className="mhead"><span>Market</span><span>Price</span><span>24h</span><span>Volume</span></div>
              <div className="mlist">
                {filtered.map((m) => (
                  <button type="button" key={m.coin} role="option" aria-selected={m.coin === coin} className="mrow" onClick={() => { setCoin(m.coin); setPickerOpen(false); setSearch(""); }}>
                    <span className="mcoin"><CoinIcon coin={m.coin} size={18} />{m.coin}</span>
                    <span className="mono">{fmtPrice(mids[m.coin] ?? m.mark)}</span>
                    <span className={`mono ${m.change24h >= 0 ? "up" : "down"}`}>{fmtPct(m.change24h * 100)}</span>
                    <span className="mono muted">{fmtBig(m.volume24h)}</span>
                  </button>
                ))}
                {filtered.length === 0 && <div className="muted" style={{ padding: 12 }}>No market matches.</div>}
              </div>
            </div>
          )}
        </div>
        <div className="mprice mono">{shownPrice ? fmtPrice(shownPrice) : "…"}</div>
        <dl className="mstats">
          <div><dt>24h change</dt><dd className={`mono ${(stat?.change24h ?? 0) >= 0 ? "up" : "down"}`}>{stat ? `${fmtPct(stat.change24h * 100)}` : "…"}</dd></div>
          <div><dt>24h volume</dt><dd className="mono">{stat ? fmtBig(stat.volume24h) : "…"}</dd></div>
          <div><dt>Open interest</dt><dd className="mono">{stat ? fmtBig(stat.openInterest) : "…"}</dd></div>
          <div><dt>Funding / 1h</dt><dd className={`mono ${(stat?.funding ?? 0) >= 0 ? "up" : "down"}`}>{stat ? `${(stat.funding * 100).toFixed(4)}%` : "…"}</dd></div>
        </dl>
      </header>

      <div className="tgrid">
        {/* Chart */}
        <section className="panel chartpanel">
          <div className="chartbar">
            <div className="tfs" role="tablist" aria-label="Timeframe">
              {TIMEFRAMES.map(([k]) => <button key={k} type="button" role="tab" aria-selected={tf === k} className="tf" onClick={() => setTf(k)}>{k}</button>)}
            </div>
            <span className="muted" style={{ fontSize: 12 }}>{coin} · {feedLabel(feed)} · your draft levels shown</span>
          </div>
          <div className="chartbox">
            <PriceChart candles={candles} live={price || null} levels={{ entry: price || 1, tp: draft.tp, sl: draft.sl, liq }} side={side} leverage={lev} mode="candles" zoom fill={false} />
          </div>
        </section>

        {/* Order ticket */}
        <aside className="panel ticket">
          {tail && (
            <div className="tailbanner">
              <span>{tail.fade ? "Fading" : "Tailing"} {tail.by ? `@${tail.by}'s` : "a"} {tail.coin} call. {tail.fade ? "Opposite side, their stop is your target." : "Same setup, your margin."}</span>
              <button type="button" onClick={() => { setTail(null); history.replaceState(null, "", "/"); }} aria-label={tail.fade ? "Stop fading" : "Stop tailing"}>✕</button>
            </div>
          )}
          <div className="seg" role="group" aria-label="Side">
            <button type="button" className="long" aria-pressed={side === 1} onClick={() => setSide(1)}>Long</button>
            <button type="button" className="short" aria-pressed={side === -1} onClick={() => setSide(-1)}>Short</button>
          </div>

          <div className="field">
            <label htmlFor="quick">Type it like a tweet</label>
            <div className="inline">
              <input id="quick" placeholder={`@xPerpBot long ${coin} 20x tp … sl …`} value={quick} onChange={(e) => setQuick(e.target.value)} onKeyDown={(e) => e.key === "Enter" && applyQuick()} />
              <button type="button" className="btn ghost sm" onClick={applyQuick}>Parse</button>
            </div>
          </div>

          <div className="field">
            <div className="lblrow"><label htmlFor="lev">Leverage</label><span className="mono">{lev}x</span></div>
            <input id="lev" type="range" min={1} max={maxLev} step={1} value={lev} onChange={(e) => setLev(Number(e.target.value))} />
            <div className="presets">{LEV_PRESETS.filter((p) => p <= maxLev).map((p) => <button key={p} type="button" aria-pressed={lev === p} onClick={() => setLev(p)}>{p}x</button>)}</div>
          </div>

          <div className="field">
            <div className="lblrow"><label htmlFor="margin">Margin (paper USD)</label><span className="mono muted">size ${(marginNum * lev).toLocaleString("en-US")}</span></div>
            <input id="margin" inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} />
            <div className="presets">{MARGIN_PRESETS.map((p) => <button key={p} type="button" aria-pressed={marginNum === p} onClick={() => setMargin(String(p))}>${p}</button>)}</div>
          </div>

          <div className="row2">
            <div className="field">
              <div className="lblrow"><label htmlFor="tp">Take profit</label>{tpUsd != null && <span className="mono up">+${tpUsd.toFixed(0)}</span>}</div>
              <input id="tp" inputMode="decimal" placeholder="price" value={tp} onChange={(e) => setTp(e.target.value)} />
              <div className="presets">{[25, 50, 100].map((p) => <button key={p} type="button" onClick={() => setTpPct(p)}>+{p}%</button>)}</div>
            </div>
            <div className="field">
              <div className="lblrow"><label htmlFor="sl">Stop loss</label>{slUsd != null && <span className="mono down">-${Math.abs(slUsd).toFixed(0)}</span>}</div>
              <input id="sl" inputMode="decimal" placeholder="price" value={sl} onChange={(e) => setSl(e.target.value)} />
              <div className="presets">{[10, 25, 50].map((p) => <button key={p} type="button" onClick={() => setSlPct(p)}>-{p}%</button>)}</div>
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

          <div className="field">
            <label htmlFor="by">Handle (shown on the card)</label>
            <input id="by" placeholder="yourhandle" value={by} onChange={(e) => setBy(e.target.value.replace(/^@/, ""))} />
          </div>

          <dl className="summary">
            <div><dt>Entry (live)</dt><dd className="mono">{price ? fmtPrice(price) : "…"}</dd></div>
            <div><dt>Liquidation</dt><dd className="mono down">{liq ? fmtPrice(liq) : "…"}</dd></div>
            <div><dt>Risk / reward</dt><dd className="mono">{rr != null ? `1 : ${rr.toFixed(2)}` : "—"}</dd></div>
            <div><dt>Fees</dt><dd className="mono muted">paper · none</dd></div>
          </dl>

          {check.errors.map((e) => <div key={e} className="note err">{e}</div>)}
          {check.warnings.map((w) => <div key={w} className="note warn">{w}</div>)}
          {err && <div className="note err">{err}</div>}

          <button type="button" className={`btn side-${side === 1 ? "long" : "short"}`} disabled={busy || !price || check.errors.length > 0} onClick={open}>
            {busy ? "Opening…" : `Open ${side === 1 ? "long" : "short"} · ${coin} ${lev}x`}
          </button>

          {opened && (
            <div className="opened">
              <strong>Opened at {fmtPrice(price)}. Link is signed.</strong>
              <input readOnly value={opened.url} onFocus={(e) => e.currentTarget.select()} aria-label="Share link" />
              <div className="actions">
                <button type="button" className="btn ghost sm" onClick={() => copy(opened.url)}>{copied ? "Copied" : "Copy"}</button>
                <a className="btn ghost sm" href={opened.url}>View card</a>
                <a className="btn sm" href={tweetHref} target="_blank" rel="noreferrer">Post on X</a>
              </div>
            </div>
          )}
        </aside>
      </div>

      <CallsTable key={feedKey} mids={mids} />
    </div>
  );
}
