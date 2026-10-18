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

/** Best-effort client address behind Vercel's proxy. */
export function clientIp(req: Request): string {
  const xf = req.headers.get("x-forwarded-for") ?? "";
  return (xf.split(",")[0] || req.headers.get("x-real-ip") || "unknown").trim().slice(0, 64);
}
