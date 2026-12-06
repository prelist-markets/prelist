# Product

## Problem

Before a token launches, its price is a guess. There is no market for it.

Price discovery for new tokens today is:

- **Manual.** Pre-launch valuation markets are created and resolved by hand, one at a time.
- **Limited to the largest launches.** Creating, funding and resolving a market by hand doesn't pay for small launches, so most launches never get one.
- **Settled off-chain.** Outcomes are decided by people reading "the most liquid price source available", with no published record of the inputs.
- **Disconnected from where tokens launch.** A launchpad or wallet can't use the odds inside its own product.

After launch, Solana traders have no options venue for betting on, or protecting against, a price range by a date. Zeta moved to Bullet, and Drift has been offline since April 2026 ([PerpFinder](https://perpfinder.com/chains/solana)).

## Solution

Prelist gives every Solana launch a market, settles it from data, and lets launchpads and wallets show it.

- **Ladders.** One question per market, split into yes/no rungs at increasing values. The rung prices form a full expected range, not a single number.
- **Starting odds from data.** New ladders open at odds fitted to comparable past launches, not guesses.
- **Settlement with receipts.** Rules are fixed before trading opens. Each settlement records its data sources, timestamps, computed value and transactions.
- **Native to Solana.** Rung outcomes are SPL tokens that launchpads, wallets and apps can read, display and build on.
- **Ranges, not just levels.** Two neighbouring rungs make a range bet (YES on the lower, NO on the upper), bought in one transaction.
- **Tradable anywhere.** Every ladder is a Solana Action, so a shared link can become a trade card in wallets and feeds.
- **Before and after launch.** The same engine runs daily and weekly price ladders on assets that already trade.

## Users

| User | Need | What Prelist gives them |
|---|---|---|
| Launch teams and launchpads | Price discovery and attention before launch, inside their own product | A funded ladder with a capped cost, and a live expected-value curve to display |
| Traders | A view on a token's value, or a range, by a date | Simple yes/no rungs, clear odds, automatic payout |
| Holders and perps traders | Protection against a drop by a date | NO positions below the current price, a simple put-like payout |
| Wallets, analysts and media | A market-based forecast | An embeddable expected-value chart and data feed |

## Market evidence

From Polymarket's public API (December 2026), "FDV one day after launch" markets:

- 167 events, about **$360M** total volume, median about **$236K** per event, median 8 price levels per event.
- Volume is concentrated: the top 10 events hold 68% of it.
- The long tail is thin: 59 events traded under $100K.
- Demand follows the launch cycle: events created in Q4 2025 traded $95.7M, and those created in Q2 2026 traded $5.4M.
- Only 7 of the 167 covered Solana-ecosystem launches.

People already trade this exact format, but only where a launch is large enough to justify manual work.

## Existing products

| Product | What it does | How Prelist differs |
|---|---|---|
| **Polymarket** | Runs FDV-after-launch markets for large launches. Markets are created and resolved manually; settlement uses "the most liquid price source available". Runs on Polygon; Solana users reach it through Jupiter. | Covers the long tail automatically, settles from data with published evidence, lets launch teams fund liquidity, and issues outcomes as Solana tokens |
| **Kalshi** (via Jupiter Predict and DFlow) | Regulated US event contracts shown inside Solana apps. Its tokenized markets on Solana hold about $0.9M TVL ([Robin Markets](https://robinmarkets.substack.com/p/the-state-of-prediction-market-defi-f42)) | Small crypto launches are outside Kalshi's listings |
| **Percolator** | Permissionless perps for Solana tokens that already have a pool. Devnet; mainnet not yet scheduled | Complementary: Prelist prices a token before a pool exists |
| **Hyperliquid HIP-4** | Outcome markets on Hyperliquid | Different chain and user base |

### If Polymarket expands to more Solana launches

For large launches it already does, and Prelist doesn't compete there: on large events, liquidity stays where it already is. The long tail is different. Polymarket's own data shows small launches don't cover the manual cost of each market, and its activity is shifting toward the regulated US market.

Prelist's model does what manual listing can't:

1. **Automatic creation.** Any announced launch can get a ladder, priced from comparable launches.
2. **Sponsor-funded liquidity.** Launch teams and launchpads fund markets on their own launch at a known, capped cost.
3. **Native composability.** Outcomes are Solana tokens that launch pages and wallets can display.
4. **One market lifecycle.** The same token moves from a launch ladder to recurring price ladders.

## Business model

- **Sponsored ladders.** Launch teams and launchpads pay a fixed budget to seed a ladder. This is a capped alternative to paying market makers.
- **Trading fees.** The pm-AMM charges 2% on the USDC leg of each swap, split equally between the Predict DAO and the market creator.
- **Data.** Expected-value feeds and embeds for launchpads, wallets and media.

### Sponsor rules

- Sponsors and their known wallets may not trade their own ladder.
- Sponsorship is shown on the ladder page.
- Settlement rules are fixed before trading opens and can't be changed by sponsors.

## Why the pm-AMM

| Mechanism | Fit for ladders |
|---|---|
| Order book | Needs market makers, who won't quote many rungs on a token with no price history |
| Constant-product AMM | Built for token pairs; loses heavily as outcomes approach certainty near expiry |
| LMSR | Fixed liquidity ignores time to expiry, so losses concentrate right before settlement |
| **pm-AMM** | Built for outcome tokens. Liquidity scales with the square root of time remaining, so expected liquidity-provider loss is spread evenly over the market's life. Sponsors can budget for it in advance. |

The pm-AMM models outcomes that evolve like a random walk, such as "price at time T", which is exactly what a ladder rung asks. Reference: [Paradigm, pm-AMM (2024)](https://www.paradigm.xyz/writing/pm-amm).

## Risks

| Risk | Mitigation |
|---|---|
| Long-tail ladders depend on sponsor-funded liquidity | Validate with launch teams early; price ladders carry the product between launches |
| Settlement trust while the keeper resolves markets | Fixed public rules, published evidence, then an on-chain resolver (see [roadmap](roadmap.md)) |
| Price manipulation in thin new pools | Time-weighted prices, minimum pool liquidity, trusted-pool filter, backup pool and Pyth cross-checks |
| The pm-AMM is unaudited, with a single upgrade key | Devnet until audits and governance are in place |
| Regulation of price-outcome contracts | Blocked regions and terms before any mainnet release; legal review |
| Cyclical launch demand | Always-on daily and weekly price ladders |
