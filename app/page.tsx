import Link from "next/link";
import OpenForm from "@/components/OpenForm";

export default function Home() {
  return (
    <main className="wrap">
      <nav className="topbar">
        <Link href="/" className="brand"><span className="brand-dot" />xPerp Paper</Link>
        <span className="badge">paper · Hyperliquid prices</span>
      </nav>
      <div className="grid">
        <section>
          <h1>Open a paper perp. Share the link. Let it speak.</h1>
          <p className="lede">
            Entry is taken from Hyperliquid the moment you open. TP, SL and leverage are locked into the link, so a call can't be
            edited after the fact. The card shows live PnL anywhere the link is posted.
          </p>
          <ol className="muted" style={{ paddingLeft: 18, display: "grid", gap: 6, fontSize: 14 }}>
            <li>Pick a market, side, leverage, TP and SL.</li>
            <li>Open. You get a signed link and an X-ready card.</li>
            <li>Post it. When TP or SL hits, the card says so.</li>
          </ol>
        </section>
        <section className="panel">
          <OpenForm />
        </section>
      </div>
    </main>
  );
}
