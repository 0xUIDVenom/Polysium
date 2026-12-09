import { createConfig } from "@privy-io/wagmi";
import { http } from "wagmi";
import { activeChain, elysium, elysiumTestnet, rpcUrl } from "@/lib/chains";

const testnetRpc = activeChain.id === elysiumTestnet.id ? rpcUrl : elysiumTestnet.rpcUrls.default.http[0];
const mainnetRpc = activeChain.id === elysium.id ? rpcUrl : elysium.rpcUrls.default.http[0];

export const privyWagmiConfig = createConfig({
  chains: [elysiumTestnet, elysium],
  transports: {
    [elysiumTestnet.id]: http(testnetRpc),
    [elysium.id]: http(mainnetRpc),
  },
  ssr: true,
});
