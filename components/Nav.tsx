"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import WalletChip from "./real/WalletChip";

const LINKS: [string, string][] = [["/trade", "Trade"], ["/contest", "Contest"], ["/leaders", "Leaders"], ["/stats", "Stats"], ["/rules", "Rules"]];

export default function Nav({ right }: { right?: React.ReactNode }) {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Main">
      <div className="navl">
        <Link href="/" className="brand" aria-label="xperp, home"><img src="/brand/mark.svg" alt="" width={28} height={28} />xperp</Link>
        {LINKS.map(([href, label]) => (
          <Link key={href} href={href} className="navlink" aria-current={path === href ? "page" : undefined}>{label}</Link>
        ))}
        <Link href="/#syntax" className="navlink">Bot</Link>
      </div>
      <div className="navr">
        {right}
        <WalletChip />
      </div>
    </nav>
  );
}
