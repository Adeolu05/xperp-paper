"use client";
// Recent calls (from the store, when enabled) and your own calls (this browser).
import { useEffect, useState } from "react";
import CoinIcon from "./CoinIcon";
import { fmtAgo, fmtPct, fmtPrice, pnlPct, sideName, STATUS_LABEL, type Position } from "@/lib/position";

interface Row { id?: string | null; ref: string; url: string; position: Position; closed?: { status: string; exitPrice: number; pnlPct: number } | null }

const KEY = "xperp:mine";
export function rememberCall(r: { ref: string; url: string; position: Position; token?: string }) {
  try {
    const list: (Row & { token?: string })[] = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    list.unshift({ ref: r.ref, url: r.url, position: r.position, token: r.token });
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 50)));
  } catch {}
}

export default function CallsTable({ mids }: { mids: Record<string, number> }) {
  const [tab, setTab] = useState<"recent" | "mine">("recent");
  const [recent, setRecent] = useState<Row[] | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [mine, setMine] = useState<Row[]>([]);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    try { setMine(JSON.parse(localStorage.getItem(KEY) ?? "[]")); } catch {}
    const load = () => fetch("/api/feed?n=30").then((r) => r.json()).then((j) => {
      setEnabled(j.enabled);
      setRecent((j.items ?? []).map((it: { id: string; position: Position; closed: Row["closed"] }) => ({ id: it.id, ref: it.id, url: `/p/${it.id}`, position: it.position, closed: it.closed })));
    }).catch(() => setRecent([]));
    load();
    const id = setInterval(load, 30_000);
    const clock = setInterval(() => setNow(Date.now()), 10_000);
    return () => { clearInterval(id); clearInterval(clock); };
  }, []);

  useEffect(() => { if (!enabled && mine.length) setTab("mine"); }, [enabled, mine.length]);

  const rows = tab === "recent" ? recent ?? [] : mine;

  return (
    <section className="panel calls">
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "recent"} onClick={() => setTab("recent")}>Recent calls</button>
        <button type="button" role="tab" aria-selected={tab === "mine"} onClick={() => setTab("mine")}>Your calls <span className="count">{mine.length}</span></button>
      </div>
      {tab === "recent" && !enabled && <div className="empty">The public feed isn't switched on for this deployment yet. Calls you open here are kept in this browser under “Your calls”.</div>}
      {rows.length === 0 && (tab === "mine" || enabled) && <div className="empty">{tab === "mine" ? "Nothing yet. Open a call above and it lands here, with its link." : recent === null ? "Loading…" : "No calls yet. Yours would be the first on the board."}</div>}
      {rows.length > 0 && (
        <div className="tablewrap">
          <table>
            <thead><tr><th>Market</th><th>Side</th><th>PnL</th><th>Status</th><th>Caller</th><th>Age</th><th>Entry</th><th>Mark / exit</th><th className="hide-sm">Target</th><th className="hide-sm">Stop</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const p = r.position;
                const mark = r.closed ? r.closed.exitPrice : mids[p.c];
                const pct = r.closed ? r.closed.pnlPct : mark ? pnlPct(p, mark) : null;
                const status = r.closed ? r.closed.status : "open";
                return (
                  <tr key={r.ref} onClick={() => (window.location.href = r.url)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && (window.location.href = r.url)}>
                    <td><span className="mcoin"><CoinIcon coin={p.c} size={18} /><b>{p.c}</b></span></td>
                    <td><span className={`side ${sideName(p.s)}`}>{sideName(p.s).toUpperCase()} {p.l}x</span></td>
                    <td className={`mono ${pct == null ? "" : pct >= 0 ? "up" : "down"}`}><b>{pct == null ? "…" : fmtPct(pct)}</b></td>
                    <td><span className={`status ${status}`}><span className="dot" />{STATUS_LABEL[status as keyof typeof STATUS_LABEL] ?? status}</span></td>
                    <td className="muted">{p.by ? <a className="bylink" href={`/u/${p.by}`} onClick={(e) => e.stopPropagation()}>@{p.by}</a> : "anon"}{p.src === "x" ? <span className="src x">X</span> : <span className="src web">web</span>}</td>
                    <td className="mono muted">{fmtAgo(now - p.ts)}</td>
                    <td className="mono">{fmtPrice(p.e)}</td>
                    <td className="mono">{mark ? fmtPrice(mark) : "…"}</td>
                    <td className="mono muted hide-sm">{p.t ? fmtPrice(p.t) : "—"}</td>
                    <td className="mono muted hide-sm">{p.x ? fmtPrice(p.x) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
