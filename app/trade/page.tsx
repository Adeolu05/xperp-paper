import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import Terminal from "@/components/Terminal";
import { SOURCE_NAME as SRC } from "@/lib/prices";

export const metadata: Metadata = { title: "Trade | xPerp", description: `Open a perp call at the live ${SRC} price and get a card you can post.`, openGraph: { title: "Trade | xPerp", description: `Open a perp call at the live ${SRC} price and get a card you can post.`, images: ["/brand-og"] }, twitter: { card: "summary_large_image", title: "Trade | xPerp", description: `Open a perp call at the live ${SRC} price and get a card you can post.`, images: ["/brand-og"] } };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function Trade({ searchParams }: Props) {
  // Old cards sent Tail (and Fade) here. Tailing is real money now and lives on the card page.
  const q = await searchParams;
  const ref = q.tail ?? q.fade;
  if (typeof ref === "string" && ref) redirect(`/p/${encodeURIComponent(ref)}#tail`);
  return (
    <main className="shell">
      <Nav />
      <h1 className="sr-only">Open a perp call</h1>
      <Terminal />
    </main>
  );
}
