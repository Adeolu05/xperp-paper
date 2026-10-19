"use client";
import dynamic from "next/dynamic";
import { realReady } from "@/lib/realflags";

const PrivyRoot = dynamic(() => import("./PrivyRoot"), { ssr: false });

/** Wraps the app in Privy only when the real-money layer is switched on; otherwise it's a no-op. */
export default function RealProviders({ children }: { children: React.ReactNode }) {
  if (!realReady()) return <>{children}</>;
  return <PrivyRoot>{children}</PrivyRoot>;
}
