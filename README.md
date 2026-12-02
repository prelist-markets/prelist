# Prelist

**Price any token before it lists.**

Before a token launches, its price is a guess. There is no market for it. Prelist gives every Solana launch a market, settles it from public data, and lets launchpads and wallets show the result.

## How it works

Every Prelist market is a **ladder**: one question, "what will this token be worth at time T?", split into yes/no rungs at increasing price levels.

| Rung | YES price | Read as |
|---|---|---|
| FDV above $100M | $0.85 | 85% likely |
| FDV above $250M | $0.62 | 62% likely |
| FDV above $500M | $0.35 | 35% likely |
| FDV above $1B | $0.12 | 12% likely |

- A YES token pays 1 USDC if its condition is true at settlement, and NO pays 1 USDC otherwise.
- Neighbouring rungs give the probability of each range. For example, 62% − 35% = 27% that FDV lands between $250M and $500M.
- Each rung is an outcome market on the [pm-AMM](https://predict-pm-amm.dev/), an automated market maker built for prediction markets.
- Ladders settle automatically from public market data ([CoinGecko](https://docs.coingecko.com/)), and every settlement publishes the data, timestamps and transactions behind it.

The same engine runs **launch ladders** (FDV one day after a token launches) and **price ladders** (an asset's price at a daily or weekly close).

## Why Prelist

- **Price discovery before launch is manual and limited.** Existing pre-launch markets are created and resolved by hand, so they cover only the largest launches.
- **Settlement should come with receipts.** Rules are fixed before trading opens, and every result can be checked against its source data.
- **The signal should live where launches happen.** Outcome tokens are Solana SPL tokens, so launchpads, wallets and apps can read and display them.
- **Solana has no options venue today.** Price ladders give traders simple range and protection positions with a fixed payout.

More detail: [product](docs/product.md) · [market rules and math](docs/market-rules.md) · [architecture](docs/architecture.md) · [roadmap](docs/roadmap.md)

## Status

Pre-release, running on **Solana devnet** with test USDC. Prices track real mainnet market data.

## Stack

| Layer | Technology |
|---|---|
| Web app | Next.js, React, Tailwind CSS, shadcn/ui, TanStack Query |
| Keeper service | Node.js, Hono |
| Data | Neon Postgres, Drizzle ORM |
| Chain | Solana, pm-AMM program and SDK, `@solana/web3.js` |
| Market data | CoinGecko API |
| Tooling | pnpm, Turborepo, TypeScript, Vitest |

## Repository layout

```
apps/
  web/        trading app and public pages
  keeper/     scheduled ladder creation and settlement
packages/
  core/       ladder math and settlement rules (pure, fully tested)
  chain/      pm-AMM and Solana client
  data/       market data client
  db/         schema and queries
docs/         product, architecture, market rules
```

## Credits

- [pm-AMM](https://github.com/sparkfun-labs/pm-amm) by Predict (MIT), program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`
- Market data by [CoinGecko](https://www.coingecko.com/)
