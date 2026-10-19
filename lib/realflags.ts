// Client-safe flags for the real-money layer. Both must be set for anything to show.
export const PRIVY_APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? "";
export const REAL_TAIL = process.env.NEXT_PUBLIC_REAL_TAIL === "1";
export const realReady = () => REAL_TAIL && !!PRIVY_APP_ID;
export const SOLANA_RPC = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
