"use client";
// The landing's menu bar. Links in a row on wide screens; on phones a Menu button opens the same
// links as a panel over the hero. Closes on a link, Escape, or a tap outside.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";
const LINKS: [string, string][] = [["/trade", "Trade"], ["/leaders", "Leaders"], ["/rules", "Rules"], ["#how", "How it works"]];

export default function HeroMenu() {
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onDown = (e: PointerEvent) => { if (!bar.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown); };
  }, [open]);

  const close = () => setOpen(false);
  return (
    <header className="hero-bar" ref={bar}>
      <Link href="/" className="hero-brand" aria-label="xperp, home"><img src="/brand/mark.svg" alt="" width={28} height={28} />xperp</Link>
      <nav className="hero-menu" aria-label="Main">
        {LINKS.map(([href, label]) => href.startsWith("#") ? <a key={href} href={href}>{label}</a> : <Link key={href} href={href}>{label}</Link>)}
      </nav>
      <div className="hero-act">
        <a className="btn ghost sm" href={`https://x.com/${BOT}`} target="_blank" rel="noreferrer">@{BOT}</a>
        <Link className="btn sm" href="/trade">Open a call</Link>
      </div>
      <button type="button" className="hero-menu-btn" aria-expanded={open} aria-controls="hero-sheet" onClick={() => setOpen((v) => !v)}>{open ? "Close" : "Menu"}</button>
      <div id="hero-sheet" className="hero-sheet" hidden={!open}>
        {LINKS.map(([href, label]) => href.startsWith("#") ? <a key={href} href={href} onClick={close}>{label}</a> : <Link key={href} href={href} onClick={close}>{label}</Link>)}
        <a href={`https://x.com/${BOT}`} target="_blank" rel="noreferrer" onClick={close}>@{BOT} on X</a>
      </div>
    </header>
  );
}
