# Polysium FAQ (launch)

**Beta.** Polysium is new software. No outside review of its contracts is published. Position caps and a pause switch are in place.

## Basics

**What is Polysium?**
A prediction market on Elysium. You trade shares in the outcome of a question. Each share pays 1 collateral unit if the outcome happens and 0 if it does not.

**What is live at launch?**
Binary and multi-outcome markets: buying, selling, positions, and claiming after resolution.

**Which chain is it on?**
Elysium, an Arbitrum Orbit Layer 2 that settles to HyperEVM. Mainnet chain ID 99901. Testnet chain ID 99801. Gas is paid in HYPE.

**Is Polysium affiliated with Hyperliquid or Kinetiq?**
No. Polysium is independent. It mirrors the HIP-4 outcome-market design and runs on Elysium.

**Who creates the markets?**
The Polysium team. There is no permissionless market creation at launch.

## Trading

**What does 27¢ mean?**
The market puts the chance of that outcome at about 27%. A winning share pays 1 collateral unit.

**What is the most I can lose?**
The amount you paid for the shares, plus gas. There is no leverage and no liquidation.

**Can I sell before the market ends?**
Yes, if the pool can take the size. Liquidity can be thin.

**What are the position limits?**
Each market has a size cap of 5,000, the protocol has a global cap of 50,000, and one wallet can commit up to 1,000 in one market. All caps are in collateral units and the admin can change them. These numbers are limits, not balances.

## Fees

**What does Polysium charge?**
The trading fee is 0. There is no setter. Gas is HYPE and is not a Polysium fee.

## Resolution

**Who decides the result?**
The resolver calls `settle(id, winner)` after the end time. That is what resolves the market. `closeMarket` only stops trading: it sets the end time to now and does not pick a winner. On testnet the deployer is the resolver until `setResolver` points it at a Safe. Resolution uses the public source stored on the market.

**Can I dispute a result?**
Not at launch. There is no dispute module.

**What if a market can't be resolved?**
It can be voided. Each outcome token is then refunded from the remaining collateral in proportion to the number of outcomes.

## Safety

**Has an outside firm reviewed the contracts?**
No review is published.

**Can the team stop trading?**
The owner can pause trading and new markets. Redeem still works while paused.

**Does Polysium hold my keys?**
No. You trade from your own wallet.

**How do I avoid scams?**
Only use polysium.app and the contract addresses in the docs. We never ask for your seed phrase. The only official X account is @0x_Polysium.

## Other products

**What about Perps, Pro and Combos?**
They are not available yet. They are labeled Coming soon. The button goes to https://x.com/0x_Polysium. There is no email form.
