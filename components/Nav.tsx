"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLivePrices } from "@/lib/live";
import { fmtPrice } from "@/lib/position";
import WalletChip from "./real/WalletChip";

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
        <Link href="/#syntax" className="navlink">Bot</Link>
      </div>
      <div className="navr">
        {right}
        <WalletChip />
        <Link href="/trade" className="live" title="Live price. Click to open a call"><span className="dot" />BTC {btc ? <b>{fmtPrice(btc)}</b> : <span className="muted">…</span>}</Link>
      </div>
    </nav>
  );
}
