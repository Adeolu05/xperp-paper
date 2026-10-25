// The PnL card on settle replies (target hit, stopped, liquidated, closed). The web app draws it
// (GET /pnl/:id, lib/pnl-card.ts) so this image stays small; the bot fetches the PNG and attaches it.
// If anything fails (route down, call still open, X refuses the upload) the reply goes out as text
// with its link, same as before cards.
import fs from "node:fs";
import path from "node:path";

type Log = (...a: unknown[]) => void;
/** The one method used from twitter-api-v2's v2 client (POST /2/media/upload, chunked). */
export interface MediaClient { uploadMedia(media: Buffer, options: { media_type: "image/png" }): Promise<string> }

/** The card PNG for a settled call, or null. */
export async function fetchCard(base: string, id: string, log: Log): Promise<Buffer | null> {
  try {
    const r = await fetch(`${base}/pnl/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(20_000) });
    if (!r.ok || !r.headers.get("content-type")?.startsWith("image/png")) { log(`card ${id}: ${r.status}, posting without it`); return null; }
    return Buffer.from(await r.arrayBuffer());
  } catch (e) {
    log(`card ${id}: ${(e as Error).message}, posting without it`);
    return null;
  }
}

/** Uploads the card; its media id, or null when X refuses it. */
export async function uploadCard(x: MediaClient, png: Buffer, log: Log): Promise<string | null> {
  try { return await x.uploadMedia(png, { media_type: "image/png" }); }
  catch (e) { log(`card upload failed: ${(e as Error).message}, posting without it`); return null; }
}

/** The reply, with the card attached when there is one. */
export const replyParams = (text: string, inReplyTo: string, mediaId?: string | null) => ({
  text,
  reply: { in_reply_to_tweet_id: inReplyTo },
  ...(mediaId ? { media: { media_ids: [mediaId] as [string] } } : {}),
});

/** A dry run posts nothing, so the card is written to disk where it can be opened. Returns the path. */
export function saveDryCard(dir: string, name: string, png: Buffer): string {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `${name.replace(/[^\w-]/g, "_")}.png`);
  fs.writeFileSync(f, png);
  return f;
}
