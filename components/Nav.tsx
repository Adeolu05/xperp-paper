import Link from "next/link";

export default function Nav({ right }: { right?: React.ReactNode }) {
  return (
    <nav className="nav">
      <div className="navl">
        <Link href="/" className="brand"><span className="brand-dot" />xPerp<span className="brand-sub">paper</span></Link>
        <Link href="/" className="navlink">Trade</Link>
        <Link href="/#calls" className="navlink">Calls</Link>
        <Link href="/leaders" className="navlink">Leaders</Link>
        <a href="https://github.com/Adeolu05/xperp-paper#hooking-up-the-bot-step-2" className="navlink" target="_blank" rel="noreferrer">Bot</a>
      </div>
      <div className="navr">
        {right}
        <span className="live"><span className="dot" />Hyperliquid</span>
      </div>
    </nav>
  );
}
