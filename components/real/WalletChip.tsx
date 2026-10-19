"use client";
import dynamic from "next/dynamic";
import { realReady } from "@/lib/realflags";
const Inner = dynamic(() => import("./WalletChipInner"), { ssr: false });
export default function WalletChip() { return realReady() ? <Inner /> : null; }
