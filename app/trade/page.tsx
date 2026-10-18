import type { Metadata } from "next";
import Nav from "@/components/Nav";
import Terminal from "@/components/Terminal";

export const metadata: Metadata = { title: "Trade | xPerp paper", description: "Open a paper perp at the live Hyperliquid price and get a card you can post.", openGraph: { title: "Trade | xPerp paper", description: "Open a paper perp at the live Hyperliquid price and get a card you can post.", images: ["/brand-og"] }, twitter: { card: "summary_large_image", title: "Trade | xPerp paper", description: "Open a paper perp at the live Hyperliquid price and get a card you can post.", images: ["/brand-og"] } };

export default function Trade() {
  return (
    <main className="shell">
      <Nav />
      <h1 className="sr-only">Open a paper perp call</h1>
      <Terminal />
    </main>
  );
}
