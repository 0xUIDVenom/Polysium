# Polysium Terms of Service and Risk Disclosure

> **Draft, needs counsel review, not legal advice.**
> Working draft for the Dec 8, 2026 launch. Not reviewed by a lawyer. Do not treat this file as a published legal agreement until counsel reviews it.

**Beta.** No outside review of the Polysium contracts is published.

## Scope
These notes apply to the interface at polysium.app and the Polysium contracts on Elysium. You use your own wallet. Transactions cannot be reversed.

## Markets
Markets are listed by the team. There is no permissionless creation. Positions are fully collateralized. There is no leverage. The most you can lose on a position is what you paid, plus gas.

## Resolution
There is no dispute module. An admin wallet or Safe resolves each market against the public source stored on that market. A result set onchain is final. A market that cannot be resolved can be voided.

## Limits and pause
Caps at launch, in collateral units: 5,000 per market, 50,000 global, 1,000 per wallet per market. The owner can change caps and can pause trading and new markets. Redeem stays available while paused. Privileged roles cannot be used to seize a user's wallet. Collateral for open positions sits in the exchange contract.

## Fees
Trading fees default to 0 during the beta. The owner can set a fee up to 5% with `setMarketFee`. Gas is HYPE, paid to the network.

## Risks
Bugs can lose funds. A share can pay 0. The resolver can be wrong or compromised. Liquidity can be thin. Elysium can halt. The collateral token can lose value. The mainnet collateral address is not decided; USDC on Elysium is the candidate and must be confirmed by the owner.

Official X account: @0xPolysium. Polysium will not ask for a seed phrase.
