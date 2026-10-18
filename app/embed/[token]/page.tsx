// The page X loads inside the post. Just the card, edge to edge.
import { notFound } from "next/navigation";
import PositionCard from "@/components/PositionCard";
import { readPosition } from "@/lib/token";
import { baseUrl } from "@/lib/url";

export default async function Embed({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = readPosition(token);
  if (!r || !r.verified) notFound();
  const base = await baseUrl();
  return (
    <div style={{ minHeight: "100%", display: "grid" }}>
      <PositionCard position={r.position} embed pageUrl={`${base}/p/${token}`} />
    </div>
  );
}
