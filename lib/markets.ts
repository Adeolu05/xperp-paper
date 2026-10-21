// Market list shapes, safe to import in the browser.

export interface MarketStat {
  coin: string;
  mark: number;
  change24h: number | null; // fraction; null until we have recorded a full day
  high24h: number | null;
  low24h: number | null;
  maxLeverage: number; // Jupiter's limit for the market (see lib/position.ts)
}

export const MARKETS = ["BTC", "ETH", "SOL", "HYPE", "XRP", "DOGE", "SUI", "BNB"];
