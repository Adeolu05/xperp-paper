"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLivePrices } from "@/lib/live";
import { fmtPrice } from "@/lib/position";

const LINKS: [string, string][] = [["/trade", "Trade"], ["/leaders", "Leaders"]];

export default function Nav({ right }: { right?: React.ReactNode }) {
  const path = usePathname();
  const { prices } = useLivePrices(["BTC"]);
  const btc = prices.BTC;
  return (
    <nav className="nav" aria-label="Main">
      <div className="navl">
        <Link href="/" className="brand">xPerp<span className="brand-sub">paper</span></Link>
        {LINKS.map(([href, label]) => (
          <Link key={href} href={href} className="navlink" aria-current={path === href ? "page" : undefined}>{label}</Link>
        ))}
        <a href="https://github.com/Adeolu05/xperp-paper#hooking-up-the-bot-step-2" className="navlink" target="_blank" rel="noreferrer">Bot</a>
      </div>
      <div className="navr">
        {right}
        <span className="live" title="Live Hyperliquid price"><span className="dot" />BTC {btc ? <b>{fmtPrice(btc)}</b> : <span className="muted">…</span>}</span>
      </div>
    </nav>
  );
}
