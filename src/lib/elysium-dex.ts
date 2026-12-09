/** Verified Uniswap v4 deployment on Elysium mainnet (chain 99901). */
export const POOL_MANAGER = "0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1" as const;
export const V4_QUOTER = "0x379f556c5a748bd7cc9baf0f7a344094ac1814f5" as const;
export const HYPE_USDC_POOL = "0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc" as const;

export const quoterAbi = [
  {
    type: "function",
    name: "quoteExactInputSingle",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          {
            name: "poolKey",
            type: "tuple",
            components: [
              { name: "currency0", type: "address" },
              { name: "currency1", type: "address" },
              { name: "fee", type: "uint24" },
              { name: "tickSpacing", type: "int24" },
              { name: "hooks", type: "address" },
            ],
          },
          { name: "zeroForOne", type: "bool" },
          { name: "exactAmount", type: "uint128" },
          { name: "hookData", type: "bytes" },
        ],
      },
    ],
    outputs: [
      { name: "amountOut", type: "uint256" },
      { name: "gasEstimate", type: "uint256" },
    ],
  },
] as const;

export const hypeUsdcKey = {
  currency0: "0x0000000000000000000000000000000000000000",
  currency1: "0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65",
  fee: 3000,
  tickSpacing: 60,
  hooks: "0x0000000000000000000000000000000000000000",
} as const;

export const swapAbi = [
  {
    type: "function",
    name: "feeBps",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint16" }],
  },
  {
    type: "function",
    name: "swapAndBuy",
    stateMutability: "payable",
    inputs: [
      { name: "marketId", type: "uint256" },
      { name: "outcome", type: "uint8" },
      { name: "minUsdc", type: "uint256" },
      { name: "minShares", type: "uint256" },
    ],
    outputs: [],
  },
] as const;

export const roundsAbi = [
  { type: "function", name: "ROUND", stateMutability: "view", inputs: [], outputs: [{ type: "uint32" }] },
  { type: "function", name: "assetCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "assetIds", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "bytes32" }] },
  {
    type: "function",
    name: "assets",
    stateMutability: "view",
    inputs: [{ type: "bytes32" }],
    outputs: [
      { name: "symbol", type: "string" },
      { name: "poolId", type: "bytes32" },
      { name: "tokenIsCurrency0", type: "bool" },
      { name: "tokenDecimals", type: "uint8" },
      { name: "quoteKind", type: "uint8" },
      { name: "hypePoolId", type: "bytes32" },
      { name: "window", type: "uint32" },
      { name: "walletCap", type: "uint256" },
      { name: "globalCap", type: "uint256" },
      { name: "minLiquidity", type: "uint128" },
      { name: "bonus", type: "uint256" },
      { name: "paused", type: "bool" },
      { name: "exists", type: "bool" },
    ],
  },
  { type: "function", name: "currentStart", stateMutability: "view", inputs: [], outputs: [{ type: "uint64" }] },
  { type: "function", name: "spot", stateMutability: "view", inputs: [{ type: "bytes32" }], outputs: [{ type: "uint256" }] },
  {
    type: "function",
    name: "twap",
    stateMutability: "view",
    inputs: [{ type: "bytes32" }],
    outputs: [
      { name: "ok", type: "bool" },
      { name: "price", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "rounds",
    stateMutability: "view",
    inputs: [
      { type: "bytes32" },
      { type: "uint64" },
    ],
    outputs: [
      { name: "start", type: "uint64" },
      { name: "up", type: "uint256" },
      { name: "down", type: "uint256" },
      { name: "startPrice", type: "uint256" },
      { name: "payoutPot", type: "uint256" },
      { name: "status", type: "uint8" },
    ],
  },
  {
    type: "function",
    name: "bet",
    stateMutability: "nonpayable",
    inputs: [
      { name: "id", type: "bytes32" },
      { name: "up", type: "bool" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "settle",
    stateMutability: "nonpayable",
    inputs: [
      { name: "id", type: "bytes32" },
      { name: "start", type: "uint64" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "claim",
    stateMutability: "nonpayable",
    inputs: [
      { name: "id", type: "bytes32" },
      { name: "start", type: "uint64" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "record",
    stateMutability: "nonpayable",
    inputs: [{ name: "id", type: "bytes32" }],
    outputs: [],
  },
] as const;
