import RealProviders from "@/components/real/Providers";
import type { Metadata, Viewport } from "next";
import "./globals.css";
import { SOURCE_NAME as SRC } from "@/lib/prices";

const SITE = (process.env.NEXT_PUBLIC_BASE_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "https://xperp-paper.vercel.app")).replace(/\/$/, "");
const TITLE = "xPerp paper: trading calls with receipts";
const DESC = `Tweet a long or short at @xPerpBot. It opens a paper perp at the live ${SRC} price and replies with a card that stays live inside X, with PnL, target, stop and a Tail button.`;

// Defaults for every page. Call pages and profiles override the image with their own.
export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: TITLE,
  description: DESC,
  openGraph: { type: "website", siteName: "xPerp paper", title: TITLE, description: DESC, url: SITE, images: [{ url: "/brand-og", width: 1200, height: 630, alt: "xPerp paper" }] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESC, images: ["/brand-og"] },
};

export const viewport: Viewport = { themeColor: "#151618", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,100..900&family=JetBrains+Mono:wght@400;700&display=swap"
        />
      </head>
      <body><RealProviders>{children}</RealProviders></body>
    </html>
  );
}
