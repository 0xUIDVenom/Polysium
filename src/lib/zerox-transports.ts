import { http } from "wagmi";
import {
  arbitrum,
  avalanche,
  base,
  bsc,
  ethereum,
  hyperEvm,
  optimism,
  polygon,
} from "@/lib/zerox-chains";

/** Public RPCs for deposit source chains. Keys stay literal so wagmi's transport map type-checks. */
export const sourceTransports = {
  [ethereum.id]: http(ethereum.rpcUrls.default.http[0]),
  [base.id]: http(base.rpcUrls.default.http[0]),
  [arbitrum.id]: http(arbitrum.rpcUrls.default.http[0]),
  [optimism.id]: http(optimism.rpcUrls.default.http[0]),
  [polygon.id]: http(polygon.rpcUrls.default.http[0]),
  [bsc.id]: http(bsc.rpcUrls.default.http[0]),
  [avalanche.id]: http(avalanche.rpcUrls.default.http[0]),
  [hyperEvm.id]: http(hyperEvm.rpcUrls.default.http[0]),
};
