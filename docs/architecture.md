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
- on-chain token data (price, supply)
- a pool's liquidity and spot price
- minute and hourly pool candles in the pool's own quote
- a token's pools, filtered to trusted quotes
- settlement inputs for a window, and recorded inputs for launch replays

Retries and rate-limit backoff come from the SDK. Reference pools must pair the token with a USD stablecoin (or SOL, for launches), because CoinGecko values pools against unknown tokens at face value and spoofed pools can claim billions in liquidity. Each response used for settlement is stored with its endpoint, parameters and fetch time.

### db
Drizzle ORM schema and SQL migrations for Neon Postgres, queried over Neon's HTTP driver from both the keeper and the web app.

```
ladders       id, kind, title, asset_symbol, token_mint, reference_pool, pyth_feed_id,
              settle_time, rule_version, status, model, next_check_at, cross_check_waited,
              review_reason, settlement
rungs         id, ladder_id, index, strike_usd, initial_price_bps, liquidity_usdc,
              market_address, market_id, create_signature, outcome, resolve_signature, resolved_at
snapshots     id, ladder_id, taken_at, value_usd, source, rung_yes_prices
pyth_samples  id, ladder_id, sample_time, feed_id, account, price_usd, conf_usd,
              publish_time, posted_slot
evidence      id, ladder_id, payload, created_at
fills         id, signature, wallet, ladder_id, rung_index, kind (buy, sell, claim), side,
              usdc, shares, block_time
```

- **Ladder status:** `creating` → `open` → `settling` → `settled`, or `review` when the rules escalate.
- **No transactions:** the HTTP driver has none, so every write is one statement and safe to repeat. Rungs are recorded one at a time as they are created on chain, a rung's outcome is written only once, and evidence is stored before a ladder is marked settled. A restarted job picks up where it stopped.
- **Constraints in the database:** starting prices within 100–9,900 bps, a price ladder must name its reference pool, and a rung's outcome and resolve signature are set together.
- **Pyth samples** are stored because an on-chain Pyth account holds only its latest price.
- **Fills** are read back from confirmed transactions (the pool vaults' balance changes), never from what the client reports, and are keyed by signature and rung so recording twice is harmless. A range bet is one transaction with two fills.
- Tests run the real migrations against in-memory Postgres (PGlite).

## Apps

### keeper
A long-running Node.js service. Its jobs talk to three small interfaces (chain, market data, Pyth), so tests run every job end to end against a real Postgres with fakes in place of the network.

| Job | Schedule | Work |
|---|---|---|
| create | every 5 minutes, plus on request | plan strikes and odds from the reference pool and a week of hourly closes, store the plan, then create and fund each rung; resume ladders left half-built; optionally keep a ladder open for the next Friday (weekly) and the next daily close, one ladder per asset per close |
| sample | 4 seconds before each minute ends | read Pyth's on-chain price for price ladders whose settlement window contains that minute end |
| settle | each minute, from second 5 | for ladders past `T`: gather data, apply the rules, then retry, wait, escalate, or resolve every rung and publish evidence |
| snapshot | every 5 minutes | store each open ladder's reference price and rung YES prices; these draw the forecast chart's history |

- **Repeat-safe creation:** a rung's market id is derived from the ladder id and rung index, so a retry after a crash finds the market it already created instead of making a second one.
- **One value per ladder:** the settlement decision and evidence draft are saved before any rung is resolved. A rerun after a crash resolves the remaining rungs against that saved value, even if newer data has arrived.
- **Chain clock:** a resolve rejected as "not expired" is retried 15 seconds later.

**Launch ladders** are created from a reviewed plan file (token, sale price, launch time and the comparable sales behind its odds, [rules section 7](market-rules.md#7-comparable-launch-model)): `pnpm --filter @prelist/keeper create-launch-ladder -- --plan launches/<name>.json`. The settle job treats them like any other ladder.

A Hono API serves `GET /health` (returns 503 when a ladder is unsettled 15 minutes after `T`, or the database is unreachable) and a token-protected `POST /admin/ladders`.

### web
Next.js App Router with React Server Components for public pages, and TanStack Query for live market state on the client.

| Route | Purpose |
|---|---|
| `/` | landing page: the live launch ladder, the market's forecast, how a ladder works |
| `/ladders` | open ladders with each market's median and middle 50%, and recently settled ones |
| `/l/[id]` | forecast chart, rungs, odds, implied distribution, one-rung and range trading, the wallet's position and claims, rules |
| `/l/[id]/blink` | the ladder's Solana Action rendered with Dialect's blink client, plus share links |
| `/portfolio` | positions, activity and claims |
| `/evidence`, `/evidence/[id]` | every settlement: the window charted per source, minute closes, requests, resolve transactions |
| `/replay`, `/replay/[symbol]` | the launch settlement engine run on 13 past launches, with the calibration chart |
| `/rules` | the market rules, rendered from `docs/market-rules.md` |
| `/admin` | operator page: ladder health, keeper status, create a ladder (token-protected) |

Route handlers build quotes, trades, range trades, sales and claims (`/api/quote`, `/api/trade`, `/api/range/*`, `/api/claim`), relay signed transactions (`/api/send`), fund burner wallets with test USDC (`/api/faucet`), and serve Solana Actions (`/actions.json`, `/api/actions/ladder/[id]`). Ladder pages also have Open Graph images, so a shared link shows the live odds.

Live state uses batched RPC reads with polling, cached on the server so many viewers share one read. RPC is Helius, called only from the server so the API key never reaches the browser. Account subscriptions over Helius WebSockets, relayed by a long-running service, replace polling once traffic justifies it.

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
