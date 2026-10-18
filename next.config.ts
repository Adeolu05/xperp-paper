import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The OG image route reads coin logos from disk; make sure they ship with it.
  outputFileTracingIncludes: { "/og/[token]": ["./public/coins/**/*", "./assets/fonts/*.woff"] },
  // Crawlers that must get metadata in <head> (not streamed). Next's default list
  // already covers Twitterbot, Discord, Slack, WhatsApp, Facebook, LinkedIn;
  // this adds Telegram, iMessage, Signal and generic preview bots.
  htmlLimitedBots:
    /[\w-]+-Google|Google-[\w-]+|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight|TelegramBot|Signal|Mastodon|Bluesky|Embedly|Iframely|curl/i,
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
