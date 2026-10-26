"use client";
import { useEffect, useMemo, useState } from "react";
import { MARKETS } from "@/lib/markets";
import { fetchCandles, fetchMids as getMids } from "@/lib/client";
import PriceChart from "./PriceChart";
import type { Candle } from "@/lib/position";
import { checkDraft, fmtPrice, liqPrice, type Side } from "@/lib/position";
import { parseCall } from "@/lib/parse";

interface Opened { url: string; embedUrl: string; warnings: string[] }

export default function OpenForm() {
  const [mids, setMids] = useState<Record<string, number>>({});
  const [coin, setCoin] = useState("BTC");
  const [side, setSide] = useState<Side>(1);
  const [lev, setLev] = useState(10);
  const [margin, setMargin] = useState("100");
  const [tp, setTp] = useState("");
  const [sl, setSl] = useState("");
  const [by, setBy] = useState("");
  const [quick, setQuick] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [copied, setCopied] = useState(false);
  const [candles, setCandles] = useState<Candle[]>([]);

  // Last hour of the selected market, so you see where your levels sit before opening.
  useEffect(() => {
    let alive = true;
    const load = () => fetchCandles(coin, Date.now() - 3_600_000).then((c) => { if (alive) setCandles(c); }).catch(() => {});
    setCandles([]);
    load();
    const id = setInterval(load, 30_000);
    return () => { alive = false; clearInterval(id); };
  }, [coin]);

  useEffect(() => {
    const tick = () => getMids().then(setMids).catch(() => {});
    tick();
    const id = setInterval(tick, 3000);
    return () => clearInterval(id);
  }, []);

  const price = mids[coin] ?? 0;
  const draft = { coin, side, leverage: lev, margin: Number(margin), tp: tp ? Number(tp) : null, sl: sl ? Number(sl) : null };
  const check = useMemo(() => (price ? checkDraft(draft, price) : { errors: [], warnings: [] }), [coin, side, lev, margin, tp, sl, price]); // eslint-disable-line react-hooks/exhaustive-deps
  const liq = price ? liqPrice({ s: side, e: price, l: lev }, Date.now()) : 0;

  function applyQuick() {
    const r = parseCall(quick);
    if ("error" in r) { setErr(r.error); return; }
    setErr(null);
    setCoin(r.coin); setSide(r.side); setLev(Math.min(100, Math.max(1, r.leverage)));
    setTp(r.tp ? String(r.tp) : ""); setSl(r.sl ? String(r.sl) : "");
  }

  async function open() {
    setBusy(true); setErr(null); setOpened(null); setCopied(false);
    try {
      const res = await fetch("/api/positions", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ coin, side: side === 1 ? "long" : "short", leverage: lev, margin: Number(margin), tp: tp || null, sl: sl || null, by: by || undefined }),
      });
      const j = await res.json();
      if (!res.ok) { setErr(j.error ?? "Something went wrong."); return; }
      setOpened(j);
    } catch { setErr("Network error. Try again."); }
    finally { setBusy(false); }
  }

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {}
  }

  const tweet = opened ? `https://twitter.com/intent/tweet?text=${encodeURIComponent(`${side === 1 ? "Long" : "Short"} ${coin} ${lev}x${tp ? ` tp ${tp}` : ""}${sl ? ` sl ${sl}` : ""}. Paper position, live PnL:`)}&url=${encodeURIComponent(opened.url)}` : "";

  return (
    <div className="form">
      <div className="ticker" role="group" aria-label="Markets">
        {MARKETS.map((m) => (
          <button key={m} type="button" className="tick" aria-pressed={m === coin} onClick={() => setCoin(m)}>
            <div className="sym">{m}-PERP</div>
            <div className="px">{mids[m] ? fmtPrice(mids[m]) : "…"}</div>
          </button>
        ))}
      </div>

      <div className="field">
        <label htmlFor="quick">Or type it like a tweet</label>
        <div className="row2" style={{ gridTemplateColumns: "1fr auto" }}>
          <input id="quick" placeholder="Open 50x long on btc tp 90k sl 75k" value={quick} onChange={(e) => setQuick(e.target.value)} onKeyDown={(e) => e.key === "Enter" && applyQuick()} />
          <button type="button" className="btn ghost" onClick={applyQuick}>Parse</button>
        </div>
      </div>

      <div className="seg" role="group" aria-label="Side">
        <button type="button" className="long" aria-pressed={side === 1} onClick={() => setSide(1)}>Long</button>
        <button type="button" className="short" aria-pressed={side === -1} onClick={() => setSide(-1)}>Short</button>
      </div>

      <div className="field">
        <label htmlFor="lev">Leverage</label>
        <div className="lev">
          <input id="lev" type="range" min={1} max={100} step={1} value={lev} onChange={(e) => setLev(Number(e.target.value))} />
          <span className="val">{lev}x</span>
        </div>
      </div>

      <div className="row2">
        <div className="field"><label htmlFor="margin">Paper margin (USD)</label><input id="margin" inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} /></div>
        <div className="field"><label htmlFor="by">Your handle (optional)</label><input id="by" placeholder="coon" value={by} onChange={(e) => setBy(e.target.value.replace(/^@/, ""))} /></div>
      </div>
      <div className="row2">
        <div className="field"><label htmlFor="tp">Take profit</label><input id="tp" inputMode="decimal" placeholder="none" value={tp} onChange={(e) => setTp(e.target.value)} /></div>
        <div className="field"><label htmlFor="sl">Stop loss</label><input id="sl" inputMode="decimal" placeholder="none" value={sl} onChange={(e) => setSl(e.target.value)} /></div>
      </div>

      {price > 0 && (
        <div className="panel" style={{ padding: 10 }}>
          <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>{coin} · last hour · your levels</div>
          <PriceChart
            candles={candles}
            live={price}
            levels={{ entry: price, tp: draft.tp, sl: draft.sl, liq }}
            side={side}
            leverage={lev}
            height={170}
          />
        </div>
      )}

      <div className="preview-kv">
        <div className="kv"><div className="k">Entry (live)</div><div className="v">{price ? fmtPrice(price) : "…"}</div></div>
        <div className="kv"><div className="k">Liquidation</div><div className="v down">{liq ? fmtPrice(liq) : "…"}</div></div>
        <div className="kv"><div className="k">Position size</div><div className="v">${(Number(margin || 0) * lev).toLocaleString("en-US")}</div></div>
      </div>

      {check.errors.map((e) => <div key={e} className="note err">{e}</div>)}
      {check.warnings.map((w) => <div key={w} className="note warn">{w}</div>)}
      {err && <div className="note err">{err}</div>}

      <button type="button" className="btn" disabled={busy || !price || check.errors.length > 0} onClick={open}>
        {busy ? "Opening…" : `Open paper ${side === 1 ? "long" : "short"} · ${coin} ${lev}x`}
      </button>

      {opened && (
        <div className="panel share">
          <strong>Position opened. Entry locked at {fmtPrice(price)}.</strong>
          <input readOnly value={opened.url} onFocus={(e) => e.currentTarget.select()} aria-label="Share link" />
          <div className="actions">
            <button type="button" className="btn ghost" onClick={() => copy(opened.url)}>{copied ? "Copied" : "Copy link"}</button>
            <a className="btn ghost" href={opened.url}>View card</a>
            <a className="btn" href={tweet} target="_blank" rel="noreferrer">Post on X</a>
          </div>
          <span className="muted" style={{ fontSize: 12 }}>The link is signed. Nobody can change the entry, TP or SL after this.</span>
        </div>
      )}
    </div>
  );
}
