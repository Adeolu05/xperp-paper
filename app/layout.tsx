import RealProviders from "@/components/real/Providers";
import type { Metadata, Viewport } from "next";
import "./globals.css";
import { SOURCE_NAME as SRC } from "@/lib/prices";

const SITE = (process.env.NEXT_PUBLIC_BASE_URL ?? "https://xperp.app").replace(/\/$/, "");
const TITLE = "xPerp: trading calls with receipts";
const BOT = process.env.NEXT_PUBLIC_BOT_HANDLE ?? "xPerpBot";
const DESC = `Tweet a long or short at @${BOT}. It opens the call at the live ${SRC} price and replies with a card that stays live inside X, with PnL, target, stop and a Tail button.`;

// Defaults for every page. Call pages and profiles override the image with their own.
export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: TITLE,
  description: DESC,
  openGraph: { type: "website", siteName: "xPerp", title: TITLE, description: DESC, url: SITE, images: [{ url: "/brand-og", width: 1200, height: 630, alt: "xPerp" }] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESC, images: ["/brand-og"] },
};

export const viewport: Viewport = { themeColor: "#030303", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500..800&family=Silkscreen&family=TikTok+Sans:wdth,wght@75..150,300..900&family=JetBrains+Mono:wght@400;700&display=swap"
        />
      </head>
      <body><RealProviders>{children}</RealProviders></body>
    </html>
  );
}
