import type { NextConfig } from "next";

// The one public address, from the same variable every page uses. A copy on another domain redirects to itself.
const SITE = (process.env.NEXT_PUBLIC_BASE_URL ?? "https://xperp.app").replace(/\/$/, "");
const HOST = new URL(SITE).hostname;
// xperp.app also owns its Fly hostname. localhost and *.fly.dev addresses have no www.
const ALIASES = HOST === "xperp.app" ? ["www.xperp.app", "xperp.fly.dev"] : HOST === "localhost" || HOST.endsWith(".fly.dev") ? [] : [`www.${HOST}`];

const nextConfig: NextConfig = {
  // The share-image routes read fonts, the mark and coin logos from disk; make sure they ship with them.
  outputFileTracingIncludes: {
    ...Object.fromEntries(["/og/[token]", "/brand-og", "/u/[handle]/og"].map((r) => [r, ["./public/coins/**/*", "./assets/fonts/*", "./app/icon.png"]])),
    "/pnl/[ref]": ["./public/coins/**/*", "./assets/fonts/*", "./assets/pnl/*", "./app/icon.png"],
  },
  // Crawlers that must get metadata in <head> (not streamed). Next's default list
  // already covers Twitterbot, Discord, Slack, WhatsApp, Facebook, LinkedIn;
  // this adds Telegram, iMessage, Signal and generic preview bots.
  htmlLimitedBots:
    /[\w-]+-Google|Google-[\w-]+|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight|TelegramBot|Signal|Mastodon|Bluesky|Embedly|Iframely|curl/i,
  // Other hostnames send people to the one address, path and query kept.
  async redirects() {
    return ALIASES.map((host) => ({
      source: "/:path*",
      has: [{ type: "host" as const, value: host }],
      destination: `${SITE}/:path*`,
      permanent: true,
    }));
  },
  async headers() {
    return [
      {
        // The embed is what X loads inside the post (Player Card iframe).
        source: "/embed/:path*",
        headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }],
      },
    ];
  },
};

export default nextConfig;
