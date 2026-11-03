// Server-only: signs positions into link tokens so entry/TP/SL can't be edited.
// Format: base64url(json) + "." + base64url(hmac-sha256)
// Stateless on purpose: no database needed for v0. Swap for a DB id later
// (keep the signature so old links still verify).
import "server-only";
import crypto from "node:crypto";
import type { Position } from "./position";

function secret(): string {
  const s = process.env.POSITION_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production") throw new Error("POSITION_SECRET is not set; refusing to sign links with a known secret.");
  return "dev-insecure-secret-change-me";
}

function mac(body: string): string {
  return crypto.createHmac("sha256", secret()).update(body).digest("base64url").slice(0, 22);
}

export function signPosition(p: Position): string {
  const body = Buffer.from(JSON.stringify(p)).toString("base64url");
  return `${body}.${mac(body)}`;
}

export function readPosition(token: string): { position: Position; verified: boolean } | null {
  const [body, sig] = decodeURIComponent(token).split(".");
  if (!body) return null;
  let position: Position;
  try {
    position = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!position || position.v !== 1 || typeof position.e !== "number" || typeof position.c !== "string") return null;
  const expected = mac(body);
  const verified =
    !!sig && sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  return { position, verified };
}

export function newNonce(): string {
  return crypto.randomBytes(5).toString("base64url");
}

/**
 * Sign a small JSON value for a server round trip the browser can't edit. `kind` names what the value is
 * ("perps-ticket", "yolo-ticket"), so a token signed for one purpose is never accepted for another, and never
 * as a position link, even though the same key signs all of them.
 */
export function signData(kind: string, v: unknown): string {
  const body = Buffer.from(JSON.stringify({ k: kind, v })).toString("base64url");
  return `${body}.${mac(body)}`;
}

export function readData<T>(kind: string, token: string): T | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = mac(body);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const j = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { k?: unknown; v?: T };
    return j && j.k === kind && j.v !== undefined ? j.v : null;
  } catch {
    return null;
  }
}
