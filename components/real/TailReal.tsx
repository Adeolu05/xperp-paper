"use client";
import dynamic from "next/dynamic";
import { realReady } from "@/lib/realflags";
import { canTailOnJupiter } from "@/lib/jup/markets";
import { PERPS_MAX, YOLO_MIN } from "@/lib/position";
import type { TailProps } from "./TailRealInner";
const Inner = dynamic(() => import("./TailRealInner"), { ssr: false, loading: () => <section className="panel realtail" id="tail"><p className="muted">Loading the tail…</p></section> });

/** Why this call can't be tailed on Jupiter, or null when it can. */
function cantTail(p: TailProps): string | null {
  if (!canTailOnJupiter(p.coin)) return `Real tails run on Jupiter, which has SOL, ETH and BTC. This call is on ${p.coin}.`;
  if (p.leverage < 2) return "Jupiter needs at least 2x, and this call is under that.";
  if (p.leverage > PERPS_MAX && p.leverage < YOLO_MIN) return `Jupiter goes up to ${PERPS_MAX}x, then from ${YOLO_MIN}x on YOLO. This call is ${p.leverage}x.`;
  return null;
}

export default function TailReal(props: TailProps & { settled: boolean }) {
  if (!realReady() || props.settled) return null;
  const why = cantTail(props);
  if (why) return <section className="panel realtail" id="tail"><p className="muted">{why}</p></section>;
  return <Inner {...props} />;
}
