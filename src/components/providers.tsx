import { useState, type ReactNode } from "react";
import { PrivyProvider } from "@privy-io/react-auth";
import { WagmiProvider as PrivyWagmiProvider } from "@privy-io/wagmi";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider } from "wagmi";
import { privyAppId, privyConfig, privyEnabled } from "@/lib/privy";
import { privyWagmiConfig } from "@/lib/wagmi-privy";
import { wagmiConfig } from "@/lib/wagmi";
import { hashQueryKey } from "@/lib/query-key";

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { queryKeyHashFn: hashQueryKey },
    },
  });
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);
  if (!privyEnabled) {
    return (
      <WagmiProvider config={wagmiConfig}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </WagmiProvider>
    );
  }
  return (
    <PrivyProvider appId={privyAppId} config={privyConfig}>
      <QueryClientProvider client={client}>
        <PrivyWagmiProvider config={privyWagmiConfig}>{children}</PrivyWagmiProvider>
      </QueryClientProvider>
    </PrivyProvider>
  );
}
