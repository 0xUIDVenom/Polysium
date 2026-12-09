import { createConfig, http, injected } from "wagmi";
import { walletConnect } from "wagmi/connectors";
import { activeChain, elysium, elysiumTestnet, rpcUrl, walletConnectProjectId } from "@/lib/chains";
import { sourceChains } from "@/lib/zerox-chains";
import { sourceTransports } from "@/lib/zerox-transports";

type Ethereumish = {
  isMetaMask?: boolean;
  isRabby?: boolean;
  isOkxWallet?: boolean;
  isOKExWallet?: boolean;
  providers?: Ethereumish[];
};

function pickProvider(match: (eth: Ethereumish) => boolean) {
  if (typeof window === "undefined") return undefined;
  const root = (window as unknown as { ethereum?: Ethereumish }).ethereum;
  if (!root) return undefined;
  const list = root.providers?.length ? root.providers : [root];
  const found = list.find(match);
  return found ? (found as never) : undefined;
}

function namedInjected(id: string, name: string, match: (eth: Ethereumish) => boolean) {
  return injected({
    shimDisconnect: true,
    target: () => {
      const provider = pickProvider(match);
      if (!provider) return undefined;
      return { id, name, provider };
    },
  });
}

export const namedWallets = [
  {
    id: "metaMask",
    name: "MetaMask",
    install: "https://metamask.io/download/",
    connector: namedInjected("metaMask", "MetaMask", (eth) => Boolean(eth.isMetaMask && !eth.isRabby && !eth.isOkxWallet)),
  },
  {
    id: "rabby",
    name: "Rabby",
    install: "https://rabby.io/",
    connector: namedInjected("rabby", "Rabby", (eth) => Boolean(eth.isRabby)),
  },
  {
    id: "okx",
    name: "OKX Wallet",
    install: "https://www.okx.com/web3",
    connector: namedInjected("okx", "OKX Wallet", (eth) => Boolean(eth.isOkxWallet || eth.isOKExWallet)),
  },
] as const;

const connectors = [
  ...namedWallets.map((wallet) => wallet.connector),
  ...(walletConnectProjectId
    ? [
        walletConnect({
          projectId: walletConnectProjectId,
          showQrModal: true,
          metadata: {
            name: "Polysium",
            description: "Outcome markets on Elysium",
            url: "https://polysium.app",
            icons: ["https://polysium.app/icon-512.png"],
          },
        }),
      ]
    : []),
];

const testnetRpc = activeChain.id === elysiumTestnet.id ? rpcUrl : elysiumTestnet.rpcUrls.default.http[0];
const mainnetRpc = activeChain.id === elysium.id ? rpcUrl : elysium.rpcUrls.default.http[0];

export const wagmiConfig = createConfig({
  chains: [elysiumTestnet, elysium, ...sourceChains],
  connectors,
  transports: {
    [elysiumTestnet.id]: http(testnetRpc),
    [elysium.id]: http(mainnetRpc),
    ...sourceTransports,
  },
  ssr: true,
});
