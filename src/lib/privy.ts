import type { PrivyClientConfig } from "@privy-io/react-auth";
import { activeChain, elysium, elysiumTestnet } from "@/lib/chains";

const PUBLIC_APP_ID = "cmxf1z7i300go0hjpohpj8sns";

/**
 * The public app id is the default. Set VITE_PRIVY_APP_ID to override it.
 * An empty value turns Privy off and the injected-wallet dialog stays.
 */
const fromEnv = (import.meta.env.VITE_PRIVY_APP_ID as string | undefined)?.trim();
export const privyAppId = fromEnv === undefined ? PUBLIC_APP_ID : fromEnv;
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
  supportedChains: [activeChain, otherChain],
};
