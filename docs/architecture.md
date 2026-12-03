# Architecture

## Overview

```mermaid
flowchart LR
  subgraph Services
    W[web<br/>Next.js]
    K[keeper<br/>Node.js + Hono]
    DB[(Neon Postgres)]
  end
  subgraph Data
    CG[CoinGecko API]
  end
  subgraph Solana
    PM[(pm-AMM program)]
  end
  U[Trader wallet] -->|swap, claim| PM
  W -->|read markets| PM
  W -->|ladders, evidence| DB
  K -->|create rungs, add liquidity, resolve| PM
  K -->|prices, candles, supply| CG
  K -->|ladders, snapshots, evidence| DB
```

- **On-chain:** prices, balances and outcomes live in the pm-AMM program.
- **In Postgres:** what the chain doesn't hold, namely ladder grouping, rules, snapshots and settlement evidence.

## Environments

| | Current | Production |
|---|---|---|
| Markets and collateral | Solana devnet, test USDC | Solana mainnet, USDC |
| Market data | CoinGecko (mainnet data) | CoinGecko, plus an on-chain price check |
| Settlement authority | Keeper key | On-chain resolver program |

CoinGecko indexes Solana mainnet only. On devnet, markets use test collateral and track real prices, and the interface says so.

## Monorepo

```
apps/
  web/          Next.js app: ladders, trading, portfolio, evidence
  keeper/       scheduled jobs and an internal Hono API
packages/
  core/         ladder math and settlement rules, no I/O
  chain/        pm-AMM and Solana client
  data/         CoinGecko client
  db/           Drizzle schema, migrations, queries
  config/       shared TypeScript and lint configuration
```

Managed with pnpm workspaces and Turborepo. Dependencies only point from apps to packages; `core` depends on nothing.

## Packages

### core
Pure TypeScript implementing [market rules](market-rules.md): strike construction, starting odds, implied distribution, positions, TWAP, FDV and rung resolution. Every rule and edge case has a unit test.

### chain
A thin wrapper over `@pm-amm/sdk`:
- create a market and deposit liquidity
- exact swap quotes
- swap, resolve and claim
- batched market reads

**Ownership check:** the client trusts only markets whose authority is the Prelist keeper, so nobody can spoof a ladder.

**Version constraint:** the pm-AMM SDK requires `@solana/web3.js` v1 (`^1.98.4`), and the wallet adapter requires `^1.99.0`. The chain layer therefore uses `@solana/web3.js` 1.99.x.

### data
Typed CoinGecko client built on the official SDK:
- on-chain token data (price, FDV, supply)
- pool candles
- pools by token
- new pools
- tokenized-asset data

Retries and rate-limit backoff come from the SDK. Reference pools must pair the token with a USD stablecoin (or SOL, for launches), because CoinGecko values pools against unknown tokens at face value and spoofed pools can claim billions in liquidity. Each response used for settlement is stored with its endpoint, parameters and fetch time.

### db
Drizzle ORM schema and SQL migrations for Neon Postgres, queried over Neon's HTTP driver from both the keeper and the web app.

```
ladders       id, kind, title, asset_symbol, token_mint, reference_pool, pyth_feed_id,
              settle_time, rule_version, status, model, next_check_at, cross_check_waited
rungs         id, ladder_id, index, strike_usd, initial_price_bps, liquidity_usdc,
              market_address, market_id, create_signature, outcome, resolve_signature
snapshots     id, ladder_id, taken_at, value_usd, source, rung_yes_prices
pyth_samples  id, ladder_id, sample_time, feed_id, account, price_usd, conf_usd,
              publish_time, posted_slot
evidence      id, ladder_id, payload, created_at
```

- **Ladder status:** `creating` → `open` → `settling` → `settled`, or `review` when the rules escalate.
- **No transactions:** the HTTP driver has none, so every write is one statement and safe to repeat. Rungs are recorded one at a time as they are created on chain, a rung's outcome is written only once, and evidence is stored before a ladder is marked settled. A restarted job picks up where it stopped.
- **Constraints in the database:** starting prices within 100–9,900 bps, a price ladder must name its reference pool, and a rung's outcome and resolve signature are set together.
- **Pyth samples** are stored because an on-chain Pyth account holds only its latest price.
- Tests run the real migrations against in-memory Postgres (PGlite).

## Apps

### keeper
A long-running Node.js service.

| Job | Schedule | Work |
|---|---|---|
| create | daily and weekly, plus on request | build strikes and odds, create and fund rungs, store the ladder |
| snapshot | every 5 minutes | store reference values for charts and audit |
| settle | every minute | for ladders past `T`: compute `V`, resolve each rung, store evidence |
| health | every 5 minutes | alert when a ladder stays unresolved 15 minutes after `T` |

A small Hono API exposes health and internal admin endpoints. Jobs are idempotent and safe to rerun.

### web
Next.js App Router with React Server Components for public pages, and TanStack Query for live market state on the client.

| Route | Purpose |
|---|---|
| `/` | live and upcoming ladders |
| `/l/[id]` | rungs, odds, implied distribution, trading, rules, evidence |
| `/portfolio` | positions and claims |
| `/replay` | settlement engine run on a past launch |

Route handlers serve read APIs and Solana Actions (Blinks).

Live state uses batched RPC reads with polling. Account subscriptions over a dedicated RPC provider replace polling once traffic justifies it.

## Settlement flow

```mermaid
sequenceDiagram
  participant K as keeper
  participant CG as CoinGecko
  participant C as core
  participant PM as pm-AMM
  participant DB as Postgres
  K->>K: ladder past settle time
  K->>CG: candles and supply for the window
  CG-->>K: data
  K->>C: compute V and outcomes
  C-->>K: V, outcomes, checks
  loop each unresolved rung
    K->>PM: resolve(YES or NO)
  end
  K->>DB: evidence record
```

## Trust model

- **Today:** the keeper key is the market authority. Rules are fixed before trading, evidence is published for every settlement, and the code is open.
- **Next:** an Anchor program whose address is the market authority. It accepts a settlement value with an evidence hash, opens a challenge window, then resolves. A multisig can veto during the window.

## Security

- Secrets stay in environment variables and are never committed.
- The keeper key lives in the host's secret store, with one key per environment.
- The keeper key holds only enough SOL for fees and liquidity.
- The web app never sees the keeper key or the CoinGecko key. Market data reaches clients only through server routes.
- Settlement logic is pure, deterministic and covered by tests before it can resolve a market.
