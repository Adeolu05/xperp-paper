import Nav from "@/components/Nav";
import Terminal from "@/components/Terminal";

export default function Home() {
  return (
    <main className="shell">
      <Nav />
      <p className="tagline">Paper perps with receipts. Entry locked from Hyperliquid at open, TP/SL signed into the link, live PnL wherever you post it.</p>
      <Terminal />
    </main>
  );
}
