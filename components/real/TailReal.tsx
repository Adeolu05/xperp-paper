"use client";
import dynamic from "next/dynamic";
import { realReady } from "@/lib/realflags";
import { canTailOnJupiter } from "@/lib/jup/markets";
const Inner = dynamic(() => import("./TailRealInner"), { ssr: false });

export default function TailReal(props: { callId: string; coin: string; side: 1 | -1; leverage: number; settled: boolean }) {
  if (!realReady() || props.settled || !canTailOnJupiter(props.coin)) return null;
  return <Inner callId={props.callId} coin={props.coin} side={props.side} leverage={props.leverage} />;
}
