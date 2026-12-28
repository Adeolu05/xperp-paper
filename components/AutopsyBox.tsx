// Under a settled call: the best and worst it stood at, and where it ended between them.
import { autopsyLine, type Autopsy, type Settled } from "@/lib/autopsy";
import { fmtAgo, fmtPct, fmtPrice, type Position } from "@/lib/position";

const tone = (n: number) => (n > 0 ? "up" : n < 0 ? "down" : "");

export default function AutopsyBox({ p, a, end }: { p: Position; a: Autopsy; end: Settled }) {
  const openedAt = p.ts;
  const lo = Math.min(a.worst.pct, 0), hi = Math.max(a.best.pct, 0);
  const at = (n: number) => (hi === lo ? 50 : ((n - lo) / (hi - lo)) * 100);
  const when = (t: number) => (t <= openedAt ? "at the open" : t >= end.exitTime ? "at the close" : `${fmtAgo(t - openedAt)} in`);
  return (
    <section className="panel autopsy" aria-labelledby="autopsyh">
      <h2 id="autopsyh">Call autopsy</h2>
      <p className="autopsy-line">{autopsyLine(p, a, end)}</p>
      <div className="autopsy-range" role="img" aria-label={`Ranged from ${fmtPct(a.worst.pct)} to ${fmtPct(a.best.pct)}, ended at ${fmtPct(end.pnlPct)}`}>
        <span className="ar-loss" style={{ width: `${at(0)}%` }} />
        <span className="ar-gain" style={{ left: `${at(0)}%`, width: `${100 - at(0)}%` }} />
        <span className="ar-end" style={{ left: `${at(end.pnlPct)}%` }} />
      </div>
      <dl className="autopsy-stats">
        <div><dt>Worst</dt><dd className={tone(a.worst.pct)}>{fmtPct(a.worst.pct)}</dd><dd className="muted">{fmtPrice(a.worst.price)}, {when(a.worst.t)}</dd></div>
        <div><dt>Best</dt><dd className={tone(a.best.pct)}>{fmtPct(a.best.pct)}</dd><dd className="muted">{fmtPrice(a.best.price)}, {when(a.best.t)}</dd></div>
        <div><dt>Ended</dt><dd className={tone(end.pnlPct)}>{fmtPct(end.pnlPct)}</dd><dd className="muted">after {fmtAgo(end.exitTime - openedAt)}</dd></div>
        {a.green != null && <div><dt>In profit</dt><dd>{Math.round(a.green * 100)}%</dd><dd className="muted">of the time</dd></div>}
      </dl>
      <p className="muted autopsy-note">After fees, from 1-minute Pyth prices.{a.gaps > 0 ? ` ${a.gaps} of ${a.minutes} minutes had no price recorded.` : ""}</p>
    </section>
  );
}
