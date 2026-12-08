import { useQuery } from "@tanstack/react-query";

export type SignedQuote = {
  marketId: string;
  priceBps: number;
  observedAt: string;
  nonce: string;
  epoch: string;
  signatures: `0x${string}`[];
  signers: `0x${string}`[];
};

const signerUrl = (import.meta.env.VITE_SIGNER_URL as string | undefined)?.replace(/\/$/, "") ?? "";

/** Fetch a fresh HIP-4 quote. The trade sends `signatures` with buy or sell. */
export function useSignedQuote(outcome: number | null, marketId: number | null) {
  return useQuery({
    queryKey: ["hip4-quote", outcome, marketId],
    enabled: Boolean(signerUrl && outcome != null && marketId != null),
    refetchInterval: 10_000,
    queryFn: async (): Promise<SignedQuote> => {
      const nonce = String(Date.now());
      const url = `${signerUrl}/quote?outcome=${outcome}&marketId=${marketId}&nonce=${nonce}`;
      const response = await fetch(url);
      if (!response.ok) throw new Error("The signer did not return a quote.");
      return response.json();
    },
  });
}

export function quoteArgs(quote: SignedQuote) {
  return {
    priceBps: quote.priceBps,
    observedAt: BigInt(quote.observedAt),
    nonce: BigInt(quote.nonce),
    signatures: quote.signatures,
  } as const;
}
