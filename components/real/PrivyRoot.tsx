"use client";
// Privy: sign in with X, embedded Solana wallet. Loaded only when NEXT_PUBLIC_PRIVY_APP_ID is set.
import { PrivyProvider } from "@privy-io/react-auth";
import { defaultSolanaRpcsPlugin } from "@privy-io/react-auth/solana";
import { PRIVY_APP_ID } from "@/lib/realflags";

export default function PrivyRoot({ children }: { children: React.ReactNode }) {
  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        loginMethods: ["twitter"],
        embeddedWallets: { solana: { createOnLogin: "users-without-wallets" }, ethereum: { createOnLogin: "off" } },
        appearance: { theme: "dark", accentColor: "#eef0f2", logo: "/icon.png", walletChainType: "solana-only" },
        plugins: [defaultSolanaRpcsPlugin()],
      }}
    >
      {children}
    </PrivyProvider>
  );
}
