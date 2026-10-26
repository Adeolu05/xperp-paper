// GET /api/feed?by=handle&n=30 -> recent positions (needs the store). Also ?open=1 for the bot.
import { NextResponse } from "next/server";
import { byTweetId, getMany, listIds, openIds, storeEnabled, type Stored } from "@/lib/store";
import { liqPrice } from "@/lib/position";

export const dynamic = "force-dynamic";

// Borrow moves an open call's liquidation price; a settled one keeps the price it had when it settled.
const liqOf = (s: Stored) => liqPrice(s.position, s.closed?.exitTime ?? Date.now());

export async function GET(req: Request) {
  if (!storeEnabled()) return NextResponse.json({ enabled: false, items: [] });
  const u = new URL(req.url);
  const tweet = u.searchParams.get("tweet");
  if (tweet) {
    const s = /^\d{1,25}$/.test(tweet) ? await byTweetId(tweet) : null;
    return NextResponse.json({ enabled: true, items: s ? [{ id: s.id, position: s.position, liquidation: liqOf(s), closed: s.closed ?? null, tweetId: s.tweetId ?? null, replyId: s.replyId ?? null }] : [] });
  }
  const by = u.searchParams.get("by")?.toLowerCase().replace(/[^\w]/g, "");
  const n = Math.min(100, Number(u.searchParams.get("n") ?? 30));
  const open = !!u.searchParams.get("open");
  const ids = open && !by ? await openIds() : await listIds(by ? `by:${by}` : "recent", open ? 100 : n);
  let stored = await getMany(ids);
  if (open) stored = stored.filter((s) => !s.closed).slice(0, n); // ?by=&open=1 → that caller's open calls, newest first
  const items = stored.map((s) => ({
    id: s.id,
    position: s.position,
    liquidation: liqOf(s),
    closed: s.closed ?? null,
    tweetId: s.tweetId ?? null,
    replyId: s.replyId ?? null,
  }));
  return NextResponse.json({ enabled: true, items });
}
