import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import PositionCard from "@/components/PositionCard";
import { fmtPrice, sideName } from "@/lib/position";
import { resolveRef } from "@/lib/resolve";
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

  return (
    <main className="wrap" style={{ maxWidth: 640 }}>
      <nav className="topbar">
        <Link href="/" className="brand"><span className="brand-dot" />xPerp Paper</Link>
        <Link href="/" className="badge" style={{ textDecoration: "none" }}>open your own</Link>
      </nav>
      {!r.verified && <div className="unverified" style={{ marginBottom: 12 }}>This link's signature doesn't match. Its numbers may have been edited. Don't trust it.</div>}
      <PositionCard position={r.position} shareRef={token} />
      <div className="share" style={{ marginTop: 16 }}>
        <input readOnly value={url} aria-label="Share link" />
        <div className="actions">
          <a className="btn" href={`https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}`} target="_blank" rel="noreferrer">Post on X</a>
          <Link className="btn ghost" href="/">Open your own</Link>
        </div>
      </div>
    </main>
  );
}
