"use client";
import { useState } from "react";
import { badgeColor, badgeText, iconPath } from "@/lib/coin-icon";

export default function CoinIcon({ coin, size = 24 }: { coin: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span
        className="coinicon badge"
        style={{ width: size, height: size, background: badgeColor(coin), fontSize: Math.max(8, size * 0.38) }}
        aria-hidden="true"
      >
        {badgeText(coin)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="coinicon" src={iconPath(coin)} width={size} height={size} alt="" aria-hidden="true" onError={() => setFailed(true)} />
  );
}
