// GET /api/stream?coins=BTC,ETH -> server-sent events with live prices: a snapshot, then every change
// (at most 4 a second). Relays what this server reads from MagicBlock, so browsers never connect there.
import { oracle } from "@/lib/oracle";
import { feedFor, scaled } from "@/lib/magicblock";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const asked = (new URL(req.url).searchParams.get("coins") ?? "").split(",").map((c) => c.trim()).filter(Boolean).slice(0, 60);
  // Feed coin -> the names the client asked with ("kPEPE" is PEPE x 1000).
  const want = new Map<string, { name: string; mult: number }[]>();
  for (const name of asked) {
    const f = feedFor(name);
    if (!f) continue;
    const list = want.get(f.feed.coin) ?? [];
    list.push({ name, mult: f.mult });
    want.set(f.feed.coin, list);
  }
  if (!want.size) return new Response("no priced coins", { status: 400 });

  const o = oracle();
  const enc = new TextEncoder();
  let stop = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(ctrl) {
      const send = (s: string) => { try { ctrl.enqueue(enc.encode(s)); } catch { stop(); } };
      const pick = (src: (coin: string) => number | null | undefined) => {
        const out: Record<string, number> = {};
        for (const [coin, names] of want) { const p = src(coin); if (p) for (const n of names) out[n.name] = scaled(p, n.mult); }
        return out;
      };
      send("retry: 3000\n\n");
      const first = pick((c) => o.fresh(c));
      if (Object.keys(first).length) send(`data: ${JSON.stringify(first)}\n\n`);
      const off = o.onTicks((changed) => { const out = pick((c) => changed[c]); if (Object.keys(out).length) send(`data: ${JSON.stringify(out)}\n\n`); });
      const ping = setInterval(() => send(": ping\n\n"), 15_000);
      stop = () => { off(); clearInterval(ping); try { ctrl.close(); } catch {} };
      req.signal.addEventListener("abort", () => stop());
    },
    cancel() { stop(); },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no", connection: "keep-alive" } });
}
