"use client";
// Ticker tape: every Hyperliquid perp, live price and 24h move, scrolling under the nav.
// The row is rendered twice so the marquee loops seamlessly. Reduced motion → static, scrollable.
import { useEffect, useMemo, useState } from "react";
import type { MarketStat } from "@/lib/hl";
import { fetchMarkets } from "@/lib/client";
import { useLivePrices } from "@/lib/live";
import { fmtPct, fmtPrice } from "@/lib/position";
import CoinIcon from "../CoinIcon";

const MAX = 28;

export default function Tape() {
  const [markets, setMarkets] = useState<MarketStat[]>([]);
  useEffect(() => {
    const load = () => fetchMarkets().then((m) => setMarkets(m.slice(0, MAX))).catch(() => {});
    load();
    const id = setInterval(load, 30_000);
    return () => clearInterval(id);
  }, []);
  const coins = useMemo(() => markets.map((m) => m.coin), [markets]);
  const { prices } = useLivePrices(coins);
  if (!markets.length) return <div className="tape empty" aria-hidden="true" />;

  const row = (dup: boolean) => (
    <ul className="tape-row" aria-hidden={dup || undefined}>
      {markets.map((m) => {
        const px = prices[m.coin] ?? m.mark;
        const up = m.change24h >= 0;
        return (
          <li key={m.coin} className="tape-item">
            <CoinIcon coin={m.coin} size={14} />
            <b>{m.coin}</b>
            <span className="num">{fmtPrice(px)}</span>
            <span className={`num ${up ? "up" : "down"}`}>{fmtPct(m.change24h * 100)}</span>
          </li>
        );
      })}
    </ul>
  );
  return (
    <div className="tape" role="region" aria-label="Live markets">
      <div className="tape-track" style={{ animationDuration: `${Math.max(40, markets.length * 2.6)}s` }}>
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}
