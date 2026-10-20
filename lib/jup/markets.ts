// Which paper markets have a real Jupiter Perps market. Kept dependency-free so pages can ask cheaply.
export const JUP_COINS = ["SOL", "ETH", "BTC"] as const;
export const canTailOnJupiter = (coin: string) => (JUP_COINS as readonly string[]).includes(coin.toUpperCase());

// Jupiter YOLO trades the same three markets, with JupUSD as collateral.
export type YoloCoin = (typeof JUP_COINS)[number];
export const YOLO_COINS: readonly string[] = JUP_COINS;
export const JUPUSD_MINT = "JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOL_MINT = "So11111111111111111111111111111111111111112";
