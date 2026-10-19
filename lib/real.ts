// Server side of the real-money layer: who is this Privy user, and which wallets and X handle are theirs.
import "server-only";
import { PrivyClient } from "@privy-io/server-auth";

const APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? "";
const APP_SECRET = process.env.PRIVY_APP_SECRET ?? "";
let client: PrivyClient | null = null;
const privy = () => (client ??= new PrivyClient(APP_ID, APP_SECRET));
export const privyEnabled = () => !!APP_ID && !!APP_SECRET;

export interface RealUser { userId: string; wallets: string[]; handle: string | null }

/** Verify the Privy access token on a request and return the user's Solana wallets and X handle. */
export async function realUser(req: Request): Promise<RealUser | null> {
  if (!privyEnabled()) return null;
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) return null;
  try {
    const claims = await privy().verifyAuthToken(token);
    const user = await privy().getUser(claims.userId);
    const wallets: string[] = [];
    let handle: string | null = null;
    for (const a of user.linkedAccounts as unknown as Array<Record<string, unknown>>) {
      if (a.type === "wallet" && a.chainType === "solana" && typeof a.address === "string") wallets.push(a.address);
      if (a.type === "twitter_oauth" && typeof a.username === "string") handle = a.username.toLowerCase();
    }
    return { userId: claims.userId, wallets, handle };
  } catch {
    return null;
  }
}
