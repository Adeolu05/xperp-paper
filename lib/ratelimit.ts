// Fixed-window rate limits on top of the store. Without a store there is no limit (local dev).
import "server-only";
import { cmd, storeEnabled } from "./store";

/** Returns true when the caller is still within `max` hits per `windowSec`. */
export async function allow(key: string, max: number, windowSec: number): Promise<boolean> {
  if (!storeEnabled()) return true;
  try {
    const k = `rl:${key}:${Math.floor(Date.now() / 1000 / windowSec)}`;
    const n = await cmd<number>("INCR", k);
    if (n === 1) await cmd("EXPIRE", k, windowSec + 5);
    return n <= max;
  } catch {
    return true; // never let the limiter itself take the site down
  }
}
