import { createConfig, http, injected } from "wagmi";
import { walletConnect } from "wagmi/connectors";
import { elysium, elysiumTestnet, rpcUrl, walletConnectProjectId } from "@/lib/chains";

const connectors = [
  injected({ shimDisconnect: true }),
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

export const wagmiConfig = createConfig({
  chains: [elysiumTestnet, elysium],
  connectors,
  transports: {
    [elysiumTestnet.id]: http(rpcUrl),
    [elysium.id]: http(elysium.rpcUrls.default.http[0]),
  },
  ssr: true,
});
