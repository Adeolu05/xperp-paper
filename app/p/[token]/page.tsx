import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import { notFound } from "next/navigation";
import PositionCard from "@/components/PositionCard";
import { fmtPrice, sideName } from "@/lib/position";
import { resolveRef } from "@/lib/resolve";
import { tailCount } from "@/lib/store";
import { normalizeTheme } from "@/lib/position";
import { baseUrl } from "@/lib/url";

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const r = await resolveRef(token);
  if (!r) return { title: "Position not found" };
  const p = r.position;
  const base = await baseUrl();
  const title = `${p.by ? `@${p.by}` : "A trader"} is ${sideName(p.s)} ${p.c} ${p.l}x`;
  const description = `Entry ${fmtPrice(p.e)}. Target ${p.t ? fmtPrice(p.t) : "none"}, stop ${p.x ? fmtPrice(p.x) : "none"}. Live PnL, tail or fade it.`;
  return {
    title,
    description,
    openGraph: { title, description, images: [`${base}/og/${token}`], url: `${base}/p/${token}` },
    // X Player Card: the embed URL renders inside the post (desktop expands it in-feed).
    twitter: {
      card: "player",
      title,
      description,
      images: [`${base}/og/${token}`],
      players: [{ playerUrl: `${base}/embed/${token}`, streamUrl: `${base}/embed/${token}`, width: 480, height: 360 }],
    },
  };
}

export default async function PositionPage({ params }: Props) {
  const { token } = await params;
  const r = await resolveRef(token);
  if (!r) notFound();
  const base = await baseUrl();
  const url = `${base}/p/${token}`;
  const tails = r.stored ? await tailCount(r.stored.id) : 0;

  return (
    <main className="wrap themed" style={{ maxWidth: 680 }} data-theme={normalizeTheme(r.position.th) ?? normalizeTheme(process.env.NEXT_PUBLIC_CARD_THEME) ?? "dark"}>
      <Nav />
      {!r.verified && <div className="unverified" style={{ marginBottom: 12 }}>This link's signature doesn't match. Its numbers may have been edited. Don't trust it.</div>}
      <PositionCard position={r.position} shareRef={token} tails={tails} />
      <div className="panel share" style={{ marginTop: 16, padding: 14 }}>
        <input readOnly value={url} aria-label="Share link" />
        <div className="actions">
          <a className="btn sm" href={`https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}`} target="_blank" rel="noreferrer">Post on X</a>
          <Link className="btn ghost sm" href="/trade">Open your own call</Link>
        </div>
      </div>
    </main>
  );
}
