import Nav from "@/components/Nav";
import Terminal from "@/components/Terminal";

export const metadata = { title: "Trade — xPerp paper", description: "Open a paper perp at the live Hyperliquid price and get a card you can post." };

export default function Trade() {
  return (
    <main className="shell">
      <Nav />
      <Terminal />
    </main>
  );
}
