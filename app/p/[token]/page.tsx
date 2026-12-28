import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import TailReal from "@/components/real/TailReal";
import { notFound } from "next/navigation";
import PositionCard from "@/components/PositionCard";
import { fmtAgo, fmtPct, fmtPrice, sideName, STATUS_LABEL } from "@/lib/position";
import { computeOutcome } from "@/lib/outcome";
import ShareBox from "@/components/ShareBox";
import AutopsyBox from "@/components/AutopsyBox";
import { getAutopsy } from "@/lib/autopsies";
import { autopsyLine, type Settled } from "@/lib/autopsy";
import CallRail, { type RailData } from "@/components/CallRail";
import { computeStats, loadCalls } from "@/lib/profile";
import { getMany, openIds, storeEnabled } from "@/lib/store";
import { getMids } from "@/lib/prices";
import { pnlPct } from "@/lib/position";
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
  const description = `Entry ${fmtPrice(p.e)}. Target ${p.t ? fmtPrice(p.t) : "none"}, stop ${p.x ? fmtPrice(p.x) : "none"}. Live PnL, and you can tail it with real money.`;
  return {
    title,
    description,
    openGraph: { title, description, images: [`${base}/og/${token}`], url: `${base}/p/${token}` },
    // X Player Card: the embed URL renders inside the post. No twitter:player:stream on purpose:
    // that tag is for a raw video file, and pointing it at a web page made the mobile apps open a
    // browser instead of loading the iframe player inline.
    twitter: { card: "player", title, description, images: [`${base}/og/${token}`] } as Metadata["twitter"],
    other: { "twitter:player": `${base}/embed/${token}`, "twitter:player:width": "480", "twitter:player:height": "360" },
  };
}

export default async function PositionPage({ params }: Props) {
  const { token } = await params;
  const r = await resolveRef(token);
  if (!r) notFound();
  const base = await baseUrl();
  const url = `${base}/p/${token}`;
  const tails = r.stored ? await tailCount(r.stored.id) : 0;
  const p = r.position;
  // Settled state for the card and the share text (stored result wins; otherwise check the candles).
  let settled: Settled | null = r.stored?.closed ? { status: r.stored.closed.status, exitPrice: r.stored.closed.exitPrice, exitTime: r.stored.closed.exitTime, pnlPct: r.stored.closed.pnlPct } : null;
  if (!settled) {
    try { const o = await computeOutcome(p, r.stored?.scanned); if (o.outcome.status !== "open") settled = { status: o.outcome.status, exitPrice: o.outcome.exitPrice as number, exitTime: o.outcome.exitTime as number, pnlPct: o.pnlPct as number }; } catch {}
  }
  // Kept only once the result itself is saved: until then the exit can still shift by a tick.
  const post = settled ? await getAutopsy(r.stored?.closed ? r.stored.id : null, p, settled) : null;
  const who = p.by ? `@${p.by}` : "A";
  const tweet = settled
    ? `${who} ${sideName(p.s)} ${p.c} ${p.l}x from ${fmtPrice(p.e)} → ${STATUS_LABEL[settled.status].toLowerCase()}, ${fmtPct(settled.pnlPct)} in ${fmtAgo(settled.exitTime - p.ts)}${post ? `. ${autopsyLine(p, post, settled)}` : ""}`
    : `${who} ${sideName(p.s)} ${p.c} ${p.l}x from ${fmtPrice(p.e)}${p.t ? `, target ${fmtPrice(p.t)}` : ""}${p.x ? `, stop ${fmtPrice(p.x)}` : ""}. Live PnL:`;

  // Rail context (needs the store): the caller's record and other open calls, and this market's other open calls.
  const rail: RailData = { stats: null, theirs: [], sameMarket: [] };
  if (storeEnabled()) {
    try {
      const [calls, open, mids] = await Promise.all([
        p.by ? loadCalls(p.by, 60) : Promise.resolve([]),
        openIds().then((ids) => getMany(ids.slice(0, 60))),
        getMids([p.c]).catch(() => ({} as Record<string, number>)),
      ]);
      if (p.by) rail.stats = computeStats(p.by, calls);
      rail.theirs = calls.filter((c) => c.status === "open" && c.id !== r.stored?.id).slice(0, 5);
      rail.sameMarket = open
        .filter((s) => s.position.c === p.c && s.id !== r.stored?.id && !s.closed)
        .sort((a, b) => b.position.ts - a.position.ts).slice(0, 5)
        .map((s) => ({ id: s.id, position: s.position, pnlPct: mids[s.position.c] ? pnlPct(s.position, mids[s.position.c], Date.now()) : null }));
    } catch {}
  }

  return (
    <main className="shell themed callpage" data-theme={normalizeTheme(r.position.th) ?? normalizeTheme(process.env.NEXT_PUBLIC_CARD_THEME) ?? "dark"}>
      <Nav />
      <div className="callgrid">
        <div className="callmain">
          <PositionCard position={r.position} shareRef={token} tails={tails} settled={settled} />
          {post && settled && <AutopsyBox p={p} a={post} end={settled} />}
          <ShareBox url={url} tweet={tweet} storeId={r.stored?.id ?? null} settled={!!settled} />
          {r.stored && <TailReal callId={r.stored.id} coin={p.c} side={p.s} leverage={p.l} tp={p.t} sl={p.x} by={p.by} settled={!!settled} />}
        </div>
        <CallRail p={p} tails={tails} data={rail} />
      </div>
    </main>
  );
}
