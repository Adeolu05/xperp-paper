// Which paper markets have a real Jupiter Perps market. Kept dependency-free so pages can ask cheaply.
export const JUP_COINS = ["SOL", "ETH", "BTC"] as const;
export const canTailOnJupiter = (coin: string) => (JUP_COINS as readonly string[]).includes(coin.toUpperCase());
