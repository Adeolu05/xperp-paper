// Shared-secret check for the bot and other trusted callers, in constant time.
import "server-only";
import crypto from "node:crypto";

export function isBotRequest(req: Request): boolean {
  const secret = process.env.BOT_SECRET;
  if (!secret) return false;
  const auth = req.headers.get("authorization") ?? "";
  const given = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const a = Buffer.from(given), b = Buffer.from(secret);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Client address for rate limits. Fly's proxy sets Fly-Client-IP itself; X-Forwarded-For's first entry can
 *  be anything the client sent, so it is only the fallback for other hosts. */
export function clientIp(req: Request): string {
  const fly = req.headers.get("fly-client-ip");
  if (fly) return fly.trim().slice(0, 64);
  const xf = req.headers.get("x-forwarded-for") ?? "";
  return (xf.split(",")[0] || req.headers.get("x-real-ip") || "unknown").trim().slice(0, 64);
}
