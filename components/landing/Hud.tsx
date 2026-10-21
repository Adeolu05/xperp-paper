"use client";
// The strip along the bottom of the hero: the UTC clock and the three coins the bot sees most.
import { useEffect, useState } from "react";
import { useLivePrices } from "@/lib/live";
import { fmtPrice } from "@/lib/position";

const COINS = ["BTC", "ETH", "SOL"];
const utc = (d: Date) => d.toISOString().slice(11, 19);

export default function Hud() {
  const { prices } = useLivePrices(COINS);
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="hud mono" data-gy>
      <span>UTC <b>{now ? utc(now) : "--:--:--"}</b></span>
      {COINS.map((c) => (
        <span key={c}>{c} <b>{prices[c] ? fmtPrice(prices[c]) : "…"}</b></span>
      ))}
    </div>
  );
}
