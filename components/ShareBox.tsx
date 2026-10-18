"use client";
// Under a card: the link, a tweet that says what happened, and Close for the caller.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function ShareBox({ url, tweet, storeId, settled }: { url: string; tweet: string; storeId: string | null; settled: boolean }) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [mine, setMine] = useState<string | null>(null); // the signed token, if this browser opened the call
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    try {
      const list = JSON.parse(localStorage.getItem("xperp:mine") ?? "[]") as { ref: string; token?: string }[];
      const hit = list.find((r) => storeId && r.ref === storeId && r.token);
      if (hit?.token) setMine(hit.token);
    } catch {}
  }, [storeId]);
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {} };
  const close = async () => {
    if (!storeId || !mine || !confirm("Close this call at the current price? This can't be undone.")) return;
    setBusy(true); setErr(null);
    try {
      const r = await fetch(`/api/positions/${storeId}/close`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: mine }) });
      const j = await r.json();
      if (!r.ok) { setErr(j.error ?? "Couldn't close."); return; }
      router.refresh();
    } catch { setErr("Network error. Try again."); } finally { setBusy(false); }
  };
  const intent = `https://twitter.com/intent/tweet?text=${encodeURIComponent(tweet)}&url=${encodeURIComponent(url)}`;
  return (
    <div className="panel share" style={{ marginTop: 16, padding: 14 }}>
      <input readOnly value={url} aria-label="Share link" onFocus={(e) => e.currentTarget.select()} />
      <div className="actions">
        <a className="btn sm" href={intent} target="_blank" rel="noreferrer">{settled ? "Post the result on X" : "Post on X"}</a>
        <button type="button" className="btn ghost sm" onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
        {!settled && mine && storeId && <button type="button" className="btn ghost sm" onClick={close} disabled={busy}>{busy ? "Closing…" : "Close at market"}</button>}
        <Link className="btn ghost sm" href="/trade">Open a call</Link>
      </div>
      {err && <div className="note err">{err}</div>}
    </div>
  );
}
