"use client";
// Privy: sign in with X (a Solana wallet is made for the user) or with a Solana wallet extension (Phantom,
// Solflare, Backpack), and link an extension to an X account. Loaded only when NEXT_PUBLIC_PRIVY_APP_ID is set.
// Wallet sign-in also has to be switched on under Login methods in the Privy dashboard.
import { PrivyProvider } from "@privy-io/react-auth";
import { defaultSolanaRpcsPlugin, toSolanaWalletConnectors } from "@privy-io/react-auth/solana";
import { PRIVY_APP_ID } from "@/lib/realflags";

const solanaConnectors = toSolanaWalletConnectors();

export default function PrivyRoot({ children }: { children: React.ReactNode }) {
  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        loginMethods: ["twitter", "wallet"],
        embeddedWallets: { solana: { createOnLogin: "users-without-wallets" }, ethereum: { createOnLogin: "off" } },
        externalWallets: { solana: { connectors: solanaConnectors } },
        appearance: {
          theme: "dark", accentColor: "#eef0f2", logo: "/icon.png", walletChainType: "solana-only",
          walletList: ["phantom", "solflare", "backpack", "detected_solana_wallets"],
        },
        plugins: [defaultSolanaRpcsPlugin()],
      }}
    >
      {children}
    </PrivyProvider>
  );
}
