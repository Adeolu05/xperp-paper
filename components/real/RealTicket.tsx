"use client";
import dynamic from "next/dynamic";
import { realReady } from "@/lib/realflags";
import type { RealTicketProps } from "./RealTicketInner";
export type { RealAction, RealOpened, RealOrder } from "./RealTicketInner";
const Inner = dynamic(() => import("./RealTicketInner"), { ssr: false, loading: () => <div className="realbox"><p className="muted">Loading your wallet…</p></div> });

export default function RealTicket(props: RealTicketProps) {
  return realReady() ? <Inner {...props} /> : null;
}
