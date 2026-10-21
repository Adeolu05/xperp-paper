// Our candle history, in Redis. Two resolutions, one hash per coin per UTC day:
//   px:1m:<COIN>:<day>    1-minute bars, kept 8 days (settlement reads these; calls expire after 7)
//   px:15m:<COIN>:<day>   15-minute bars, kept 60 days (long charts)
// Field = bar open time in ms, value = "o|h|l|c|first|last". Writes merge inside Redis (MERGE_LUA in ./bars.ts),
// so two servers writing the same minute during a deploy end up with one correct bar.
import "server-only";
import { cmd, storeEnabled } from "./store";
import { DAY, MERGE_LUA, QUARTER, unpackBar, packBar, type Bar } from "./bars.ts";

const KEEP_1M_S = 8 * 86_400;
const KEEP_15M_S = 60 * 86_400;
export const HISTORY_1M_MS = KEEP_1M_S * 1000; // 1m bars this old are still there (a day key expires 8 days after its last write)

const key = (res: "1m" | "15m", coin: string, day: number) => `px:${res}:${coin}:${day}`;

const BATCH = 400; // keys per EVAL

/** Write 1-minute bars (and fold them into 15-minute bars). */
export async function saveBars(items: { coin: string; bar: Bar }[]): Promise<void> {
  if (!storeEnabled() || !items.length) return;
  const keys: string[] = [], args: (string | number)[] = [];
  for (const { coin, bar } of items) {
    const [o, h, l, c, first, last] = packBar(bar).split("|");
    keys.push(key("1m", coin, Math.floor(bar.t / DAY)));
    args.push(String(bar.t), o, h, l, c, first, last, KEEP_1M_S);
    const q = Math.floor(bar.t / QUARTER) * QUARTER;
    keys.push(key("15m", coin, Math.floor(q / DAY)));
    args.push(String(q), o, h, l, c, first, last, KEEP_15M_S);
  }
  for (let i = 0; i < keys.length; i += BATCH) {
    const k = keys.slice(i, i + BATCH);
    await cmd("EVAL", MERGE_LUA, k.length, ...k, ...args.slice(i * 8, (i + BATCH) * 8));
  }
}

/** Stored bars for a coin with open time in [from, to], 1-minute or 15-minute. */
export async function loadBars(coin: string, res: "1m" | "15m", from: number, to: number): Promise<Bar[]> {
  if (!storeEnabled()) return [];
  const days: number[] = [];
  for (let d = Math.floor(from / DAY); d <= Math.floor(to / DAY); d++) days.push(d);
  const replies = await Promise.all(days.map((d) => cmd<string[] | Record<string, string> | null>("HGETALL", key(res, coin, d))));
  const out: Bar[] = [];
  for (const r of replies) {
    // ioredis' raw call gives [field, value, ...]; Upstash REST gives the same flat list.
    const pairs = Array.isArray(r) ? r : r ? Object.entries(r).flat() : [];
    for (let i = 0; i + 1 < pairs.length; i += 2) {
      const t = Number(pairs[i]);
      if (t < from || t > to) continue;
      const b = unpackBar(t, pairs[i + 1]);
      if (b) out.push(b);
    }
  }
  return out.sort((a, b) => a.t - b.t);
}
