import type { NextConfig } from "next";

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
  // xperp.app is the one address: www and the Fly hostname send people there, path and query kept.
  async redirects() {
    return ["www.xperp.app", "xperp.fly.dev"].map((host) => ({
      source: "/:path*",
      has: [{ type: "host" as const, value: host }],
      destination: "https://xperp.app/:path*",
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
