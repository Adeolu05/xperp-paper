// Tiny server-side TTL cache with request coalescing. One warm serverless instance
// serves many viewers from a single upstream call instead of one call per viewer,
// which is what keeps us under Hyperliquid's per-IP limits when a card goes viral.
import "server-only";

type Entry<T> = { value: T; expires: number };
const store = new Map<string, Entry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key) as Entry<T> | undefined;
  if (hit && hit.expires > now) return hit.value;

  const pending = inflight.get(key) as Promise<T> | undefined;
  if (pending) return pending;

  const p = load()
    .then((value) => {
      store.set(key, { value, expires: Date.now() + ttlMs });
      if (store.size > 500) for (const [k, e] of store) if (e.expires < Date.now()) store.delete(k);
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  // Serve stale on upstream failure rather than erroring the viewer.
  return p.catch((err) => { if (hit) return hit.value; throw err; });
}
