"use client";
// Real open calls from the board, floating around the hero with their live PnL. Each is a link.
import { useMemo } from "react";
import Link from "next/link";
import { useLivePrices } from "@/lib/live";
import { fmtPct, pnlPct, sideName, type Position } from "@/lib/position";
import CoinIcon from "../CoinIcon";

export interface ChipRow { id: string; position: Position }

export default function LiveChips({ rows }: { rows: ChipRow[] }) {
  const coins = useMemo(() => Array.from(new Set(rows.map((r) => r.position.c))), [rows]);
  const { prices } = useLivePrices(coins);
  if (!rows.length) return null;
  return (
    <div className="chips" aria-label="Live calls right now">
      {rows.slice(0, 4).map((r, i) => {
        const p = r.position;
        const px = prices[p.c];
        const pct = px ? pnlPct(p, px) : null;
        return (
          <Link key={r.id} href={`/p/${r.id}`} className={`chip c${i} ${pct == null ? "" : pct >= 0 ? "win" : "loss"}`} style={{ animationDelay: `${i * 1.3}s` }}>
            <CoinIcon coin={p.c} size={16} />
            <span className="who">{p.by ? `@${p.by}` : "anon"}</span>
            <span className="what">{sideName(p.s)} {p.c} {p.l}x</span>
            <b className="num">{pct == null ? "…" : fmtPct(pct)}</b>
          </Link>
        );
      })}
    </div>
  );
}
