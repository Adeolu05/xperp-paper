// Server-side: turn a short id OR a signed token into a position.
import "server-only";
import { readPosition } from "./token";
import { getPosition, type Stored } from "./store";
import type { Position } from "./position";

export interface Resolved { position: Position; token: string; verified: boolean; stored: Stored | null }

export async function resolveRef(ref: string): Promise<Resolved | null> {
  // Short ids are 7 chars with no dot; tokens are long and contain a dot.
  if (!ref.includes(".") && ref.length <= 12) {
    const s = await getPosition(ref);
    if (!s) return null;
    const r = readPosition(s.token);
    if (!r || !r.verified) return null;
    return { position: r.position, token: s.token, verified: true, stored: s };
  }
  // A token whose signature doesn't match is treated as not existing: no page, no image, no API.
  const r = readPosition(ref);
  if (!r || !r.verified) return null;
  return { position: r.position, token: ref, verified: true, stored: null };
}
