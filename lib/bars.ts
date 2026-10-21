// Candles we record ourselves from live ticks. Pure code: building, merging, bucketing.
//
// A bar also keeps the time of its first and last tick. Two writers (an old and a new server during a
// deploy) can each hold part of the same minute; merging by those times gives the right open and close,
// and merging is safe to repeat, so a forming bar can be written again and again as it changes.
import type { Candle } from "./position";

export interface Bar extends Candle { first: number; last: number }

export const MINUTE = 60_000;
export const QUARTER = 15 * MINUTE;
export const DAY = 86_400_000;

const INTERVALS: [string, number][] = [
  ["1m", 60_000],
  ["5m", 300_000],
  ["15m", 900_000],
  ["1h", 3_600_000],
  ["4h", 14_400_000],
  ["1d", 86_400_000],
];
export const INTERVAL_MS: Record<string, number> = Object.fromEntries(INTERVALS);

/** Pick the finest candle size that covers the age in ~5000 candles. */
export function pickInterval(ageMs: number): [string, number] {
  for (const iv of INTERVALS) if (ageMs / iv[1] < 4900) return iv;
  return INTERVALS[INTERVALS.length - 1];
}

export function mergeBar(a: Bar, b: Bar): Bar {
  const early = b.first < a.first ? b : a;
  const late = b.last > a.last ? b : a;
  return { t: a.t, o: early.o, h: Math.max(a.h, b.h), l: Math.min(a.l, b.l), c: late.c, first: early.first, last: late.last };
}

/** Group bars into wider buckets (5m from 1m, 1h from 15m...). Input in any order; output sorted. */
export function bucket(bars: Bar[], ms: number): Bar[] {
  const out = new Map<number, Bar>();
  for (const b of [...bars].sort((x, y) => x.t - y.t)) {
    const t = Math.floor(b.t / ms) * ms;
    const cur = out.get(t);
    out.set(t, cur ? mergeBar(cur, { ...b, t }) : { ...b, t });
  }
  return [...out.values()].sort((x, y) => x.t - y.t);
}

/**
 * mergeBar inside Redis, for many bars in one call. KEYS[i] gets ARGV[(i-1)*8 + 1..8] =
 * field, o, h, l, c, first, last, ttl. Compares as numbers, writes the original strings back.
 */
export const MERGE_LUA = `
for i = 1, #KEYS do
  local b = (i - 1) * 8
  local f, o, h, l, c, fi, la = ARGV[b+1], ARGV[b+2], ARGV[b+3], ARGV[b+4], ARGV[b+5], ARGV[b+6], ARGV[b+7]
  local cur = redis.call('HGET', KEYS[i], f)
  if cur then
    local p = {}
    for x in string.gmatch(cur, '[^|]+') do p[#p+1] = x end
    if tonumber(p[5]) < tonumber(fi) then o = p[1]; fi = p[5] end
    if tonumber(p[2]) > tonumber(h) then h = p[2] end
    if tonumber(p[3]) < tonumber(l) then l = p[3] end
    if tonumber(p[6]) > tonumber(la) then c = p[4]; la = p[6] end
  end
  redis.call('HSET', KEYS[i], f, o .. '|' .. h .. '|' .. l .. '|' .. c .. '|' .. fi .. '|' .. la)
  redis.call('EXPIRE', KEYS[i], ARGV[b+8])
end
return #KEYS`;

/** Store format: "o|h|l|c|first|last". */
export const packBar = (b: Bar) => `${b.o}|${b.h}|${b.l}|${b.c}|${b.first}|${b.last}`;
export function unpackBar(t: number, s: string): Bar | null {
  const p = s.split("|").map(Number);
  if (p.length !== 6 || p.some((n) => !Number.isFinite(n))) return null;
  return { t, o: p[0], h: p[1], l: p[2], c: p[3], first: p[4], last: p[5] };
}

/**
 * Live ticks -> 1-minute bars, per coin. Keeps the last `keepMs` in memory and remembers which
 * bars changed since the last `takeChanged()`, so only those are written to the store.
 */
export class BarBook {
  private bars = new Map<string, Map<number, Bar>>();
  private changed = new Map<string, Set<number>>();
  private keepMs: number;
  constructor(keepMs = DAY) { this.keepMs = keepMs; }

  tick(coin: string, price: number, at: number) {
    const t = Math.floor(at / MINUTE) * MINUTE;
    let m = this.bars.get(coin);
    if (!m) this.bars.set(coin, (m = new Map()));
    const b = m.get(t);
    if (!b) m.set(t, { t, o: price, h: price, l: price, c: price, first: at, last: at });
    else {
      if (price > b.h) b.h = price;
      if (price < b.l) b.l = price;
      if (at >= b.last) { b.c = price; b.last = at; }
      if (at < b.first) { b.o = price; b.first = at; }
    }
    let ch = this.changed.get(coin);
    if (!ch) this.changed.set(coin, (ch = new Set()));
    ch.add(t);
  }

  /** Bars changed since the last call (copies), and forget that they changed. */
  takeChanged(): { coin: string; bar: Bar }[] {
    const out: { coin: string; bar: Bar }[] = [];
    for (const [coin, ts] of this.changed) {
      const m = this.bars.get(coin);
      for (const t of ts) { const b = m?.get(t); if (b) out.push({ coin, bar: { ...b } }); }
    }
    this.changed.clear();
    return out;
  }

  /** Put bars back as changed (after a failed write). */
  markChanged(items: { coin: string; bar: Bar }[]) {
    for (const { coin, bar } of items) {
      let ch = this.changed.get(coin);
      if (!ch) this.changed.set(coin, (ch = new Set()));
      ch.add(bar.t);
    }
  }

  /** 1-minute bars for a coin with open time in [from, to]. */
  range(coin: string, from: number, to: number): Bar[] {
    const m = this.bars.get(coin);
    if (!m) return [];
    const out: Bar[] = [];
    for (const b of m.values()) if (b.t >= from && b.t <= to) out.push({ ...b });
    return out.sort((x, y) => x.t - y.t);
  }

  prune(now: number) {
    const cut = now - this.keepMs;
    for (const m of this.bars.values()) for (const t of m.keys()) if (t < cut) m.delete(t);
  }
}
