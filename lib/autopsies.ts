// Autopsies are worked out once, when a call settles, and kept: the 1-minute prices behind them are
// deleted after 8 days. Stored apart from the call so saving one can't undo a change the bot is making.
import "server-only";
import { autopsy, type Autopsy, type Settled } from "./autopsy.ts";
import { getCandles } from "./prices";
import type { Position } from "./position";
import { cmd, storeEnabled } from "./store";

export async function getAutopsy(id: string | null, p: Position, end: Settled): Promise<Autopsy | null> {
  const key = id && storeEnabled() ? `autopsy:${id}` : null;
  try {
    if (key) {
      const had = await cmd<string | null>("GET", key);
      if (had) return JSON.parse(had) as Autopsy;
    }
    const a = autopsy(p, end, await getCandles(p.c, p.ts, end.exitTime, "1m"));
    if (a && key) await cmd("SET", key, JSON.stringify(a));
    return a;
  } catch {
    return null; // no feed or no store right now: the call still shows, just without this
  }
}
