import type { PrivyClientConfig } from "@privy-io/react-auth";
import { activeChain, elysium, elysiumTestnet } from "@/lib/chains";
import { sourceChains } from "@/lib/zerox-chains";

/**
 * Privy turns on only when VITE_PRIVY_APP_ID is set (Vercel holds the Polysium app id).
 * An unset or empty value leaves the injected-wallet dialog and skips X account linking.
 */
const fromEnv = (import.meta.env.VITE_PRIVY_APP_ID as string | undefined)?.trim() ?? "";
export const privyAppId = fromEnv;
export const privyEnabled = privyAppId.length > 0;

const otherChain = activeChain.id === elysium.id ? elysiumTestnet : elysium;

export const privyConfig: PrivyClientConfig = {
  appearance: {
    theme: "dark",
    accentColor: "#8B9CFF",
    logo: "/icon-512.png",
    landingHeader: "Log in to Polysium",
    loginMessage: "Trading uses your Elysium wallet. A linked Solana wallet is identity only.",
    walletChainType: "ethereum-and-solana",
    walletList: [
      "metamask",
      "rabby_wallet",
      "okx_wallet",
      "coinbase_wallet",
      "wallet_connect",
      "phantom",
      "solflare",
      "backpack",
      "detected_ethereum_wallets",
      "detected_solana_wallets",
    ],
  },
  loginMethods: ["google", "twitter", "email", "wallet"],
  embeddedWallets: {
    ethereum: { createOnLogin: "users-without-wallets" },
    solana: { createOnLogin: "off" },
  },
  defaultChain: activeChain,
  supportedChains: [activeChain, otherChain, ...sourceChains],
};
