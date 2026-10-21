import type { Metadata } from "next";
import Nav from "@/components/Nav";
import Terminal from "@/components/Terminal";
import { SOURCE_NAME as SRC } from "@/lib/prices";

export const metadata: Metadata = { title: "Trade | xPerp", description: `Open a perp call at the live ${SRC} price and get a card you can post.`, openGraph: { title: "Trade | xPerp", description: `Open a perp call at the live ${SRC} price and get a card you can post.`, images: ["/brand-og"] }, twitter: { card: "summary_large_image", title: "Trade | xPerp", description: `Open a perp call at the live ${SRC} price and get a card you can post.`, images: ["/brand-og"] } };

export default function Trade() {
  return (
    <main className="shell">
      <Nav />
      <h1 className="sr-only">Open a perp call</h1>
      <Terminal />
    </main>
  );
}
