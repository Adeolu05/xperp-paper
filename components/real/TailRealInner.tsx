"use client";
// Tail a call with real money: the same market, side, leverage, target and stop, opened on Jupiter from the
// user's own wallet (Jupiter Perps up to 250x, Jupiter YOLO from 500x). The tailer picks only the amount.
// Once the trade lands, the tailer gets their own card for it, marked real and counted as a tail of this call.
import { useState } from "react";
import { useLivePrices } from "@/lib/live";
import { fmtPrice, isYolo } from "@/lib/position";
import RealTicketInner, { type RealOpened } from "./RealTicketInner";

export interface TailProps { callId: string; coin: string; side: 1 | -1; leverage: number; tp: number | null; sl: number | null; by?: string }

const PERPS_AMOUNTS = [10, 25, 50, 100]; // Jupiter Perps' smallest margin is $10
const YOLO_AMOUNTS = [5, 10, 25, 100]; // Jupiter YOLO's is $5
const MAX_LINK = 1000; // same cap as bot/tail.ts: a shared link can't fill in a big number

/** The amount from a "tail $25" link (?amt=25), when it's one that can be used. It only fills the box in. */
function amountFromLink(min: number): string | null {
  const raw = new URLSearchParams(window.location.search).get("amt") ?? "";
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(raw)) return null;
  return Number(raw) >= min && Number(raw) <= MAX_LINK ? raw : null;
}

export default function TailRealInner(p: TailProps) {
  const yolo = isYolo({ l: p.leverage });
  const [amount, setAmount] = useState(() => amountFromLink(yolo ? 5 : 10) ?? (yolo ? "5" : "10"));
  const [handle, setHandle] = useState("");
  const [card, setCard] = useState<string | null>(null);
  const { prices } = useLivePrices([p.coin]);
  const price = prices[p.coin] ?? null;
  const long = p.side === 1;

  // A level the price has already passed can't be a Jupiter order any more, so the tail goes without it.
  // Jupiter YOLO has no target or stop at all.
  const live = (lvl: number | null, above: boolean) => (lvl != null && price != null && (above ? lvl > price : lvl < price) ? lvl : null);
  const tp = yolo ? null : live(p.tp, long);
  const sl = yolo ? null : live(p.sl, !long);
  const passed = price == null || yolo ? [] : [p.tp != null && tp == null ? "target" : null, p.sl != null && sl == null ? "stop" : null].filter(Boolean);
  const margin = Number(amount) || 0;

  async function onOpened(o: RealOpened): Promise<string | null> {
    try {
      const res = await fetch("/api/positions", {
        method: "POST",
        headers: { "content-type": "application/json", ...(o.auth ? { authorization: `Bearer ${o.auth}` } : {}) },
        body: JSON.stringify({ coin: o.coin, side: o.side === 1 ? "long" : "short", leverage: o.leverage, margin: o.margin, tp: o.tp, sl: o.sl, by: handle || undefined, tail: p.callId, real: o.txid }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return j.error ?? "Something went wrong.";
      setCard(j.url);
      return null;
    } catch {
      return "Network error.";
    }
  }

  return (
    <section className="panel realtail" id="tail" aria-labelledby="tailh">
      <div className="rt-head">
        <h2 id="tailh" className="tabh">Tail it with real money</h2>
        <span className="muted">{p.by ? `@${p.by}'s` : "The same"} setup on Jupiter, from your own wallet</span>
      </div>
      <p className="rt-setup">
        <b>{long ? "Long" : "Short"} {p.coin} {p.leverage.toLocaleString("en-US")}x</b>
        {yolo ? ", no target or stop (Jupiter YOLO has none)" : `, target ${tp ? fmtPrice(tp) : "none"}, stop ${sl ? fmtPrice(sl) : "none"}`}
      </p>
      {passed.length > 0 && <div className="note">The price is already past the call&apos;s {passed.join(" and ")}, so your tail opens without {passed.length > 1 ? "them" : "it"}.</div>}
      <div className="field">
        <label htmlFor="tailamt">Amount, USD</label>
        <input id="tailamt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <div className="presets">
          {(yolo ? YOLO_AMOUNTS : PERPS_AMOUNTS).map((a) => <button key={a} type="button" aria-pressed={margin === a} onClick={() => setAmount(String(a))}>${a}</button>)}
        </div>
      </div>
      <RealTicketInner
        coin={p.coin} side={p.side} leverage={p.leverage} margin={margin} tp={tp} sl={sl} canOpen={price != null && margin > 0}
        tailRef={p.callId} verb="Tail" opened={false} onOpened={onOpened} onReset={() => {}} onHandle={setHandle}
      />
      {card && <div className="note" role="status">Your tail has its own card to share: <a href={card}>{card.replace(/^https?:\/\//, "")}</a></div>}
    </section>
  );
}
