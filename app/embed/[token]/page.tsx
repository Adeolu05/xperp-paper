// The page X loads inside the post. Just the card, edge to edge.
import { notFound } from "next/navigation";
import PositionCard from "@/components/PositionCard";
import { resolveRef } from "@/lib/resolve";
import { baseUrl } from "@/lib/url";

export default async function Embed({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await resolveRef(token);
  if (!r || !r.verified) notFound();
  const base = await baseUrl();
  return (
    <div style={{ height: "100%" }} data-theme={r.position.th ?? process.env.NEXT_PUBLIC_CARD_THEME ?? "glass"} className="themed">
      <PositionCard position={r.position} embed pageUrl={`${base}/p/${token}`} shareRef={token} />
    </div>
  );
}
