# Prelist

**Price any token before it lists.**

Before a token launches, its price is a guess. There is no market for it. Prelist gives every Solana launch a market, settles it from public on-chain data, and publishes the evidence so anyone can check the result.

**[Open the app](https://prelist-markets.vercel.app)** · [Launch replays](https://prelist-markets.vercel.app/replay) · [Settlement evidence](https://prelist-markets.vercel.app/evidence) · [Market rules](https://prelist-markets.vercel.app/rules) · [Keeper health](https://keeper-production-1c785025.up.railway.app/health)

![The GARDEN launch ladder: the market's live FDV forecast, six rungs with odds, and the trade panel](docs/images/ladder.png)

## How it works

Every Prelist market is a **ladder**: one question, "what will this token be worth at time T?", split into yes/no rungs at increasing levels.

| Rung | YES price | Read as |
|---|---|---|
| FDV above $100M | $0.85 | 85% likely |
| FDV above $250M | $0.62 | 62% likely |
| FDV above $500M | $0.35 | 35% likely |
| FDV above $1B | $0.12 | 12% likely |

- A YES token pays 1 USDC if its condition is true at settlement; NO pays 1 USDC otherwise.
- Neighbouring rungs give the chance of each range: 62% − 35% = 27% that FDV lands between $250M and $500M. The app draws this distribution live.
- Each rung is its own market on the [pm-AMM](https://www.paradigm.xyz/writing/pm-amm), an automated market maker designed for outcome tokens.
- A keeper creates ladders, prices their starting odds, settles them from [CoinGecko](https://www.coingecko.com/en/api) pool data at a fixed time, and publishes every input.

The same engine runs **launch ladders** (a token's FDV one day after launch) and **price ladders** (an asset's price at a daily or weekly close). Daily and weekly SOL price ladders run on devnet now, and so does the first live launch ladder: GARDEN, a MetaDAO sale closing 11 Dec 2026, priced from 11 past MetaDAO sales (market rules 7). Launch ladders are also demonstrated on 13 past launches in [replays](#launch-replays).

## Try it in two minutes

![The landing page, led by the live GARDEN launch ladder](docs/images/landing.png)

1. Open [prelist-markets.vercel.app](https://prelist-markets.vercel.app) and open the ladder on the landing page, or pick one under **Ladders**: the GARDEN launch, today's SOL close or Friday's.
2. **Connect wallet → Start with a burner wallet.** The burner gets 1,000 test USDC, and Prelist pays its network fees, so it needs no SOL. Phantom, Solflare and Backpack on devnet work too.
3. Pick a rung and buy YES or NO. The quote is simulated on-chain against the live pool; the trade cancels if the fill would be more than 1% worse. Or switch to **Range** (or click a bar of the distribution) to bet that the price lands between two strikes.
4. Your position appears under the rungs, with its value and P&L. Switch to **Sell** to sell shares back to the pool before the close.
5. After the close, the keeper settles the ladder on its own. Open its record under **Evidence**, then claim winnings on the ladder page or from **Portfolio**.
6. Open **Replays** to watch the launch settlement engine run on past Solana launches.

## Settlement you can check

Rules are fixed before trading opens ([docs/market-rules.md](docs/market-rules.md), versioned, also at [/rules](https://prelist-markets.vercel.app/rules)). In short:

- **The price** is a time-weighted average of 1-minute closes on the asset's reference pool: 5 minutes before the close for price ladders, 30 minutes for launch ladders. Launch ladders settle on FDV: that price × total supply.
- **Only trusted pools count:** pools against USDC or USDT, or SOL for launch ladders. A pool against an unknown token can report any liquidity it likes. The reference pool needs $50,000 of liquidity for price ladders and $10,000 for launch ladders, whose pools start small.
- **Each pool's own exchange rate** is used, never a data provider's USD conversion, so every number can be recomputed from the pool alone. SOL prices are converted with SOL's own pool over the same minutes.
- **Guards:** a TWAP needs trades in at least half its minutes; thin or missing data falls back to a backup pool, then to manual review. Price ladders are cross-checked against Pyth's on-chain feed (or the backup pool), and a gap above 0.5% holds settlement for review.
- **Evidence:** every settlement publishes each minute's close, the pools used, every CoinGecko request with its time, and every resolution transaction.

![An evidence record: the settlement window charted for each source, the minute closes, and each rung's resolution transaction](docs/images/evidence.png)

## Launch replays

[Replays](https://prelist-markets.vercel.app/replay) run the launch settlement engine on 13 well-known Solana launches, from JTO (December 2023) to MET (October 2025). For each one the engine finds the first trade, takes the day-one settlement window, picks the pool, computes the TWAP and FDV, and resolves the ladder Prelist would have opened.

- **8 launches settle**, from DRIFT at $307M to TRUMP at $60.7B. **5 are held for review**, as the live rules would do: JUP, W, CLOUD and PUMP had no trusted pool trading in half the window's minutes, and KMNO traded mostly against SOL at a time when no SOL pool has minute history to convert with.
- **No hindsight.** Each ladder's starting odds come only from launches that had already settled when it launched (the comparable-launch model in [rules section 7](docs/market-rules.md#7-comparable-launch-model)).
- **Accuracy.** Those odds score a Brier score of 0.220 over 36 rungs. Lower is better; always guessing 50% scores 0.25. A calibration chart on the replays page plots starting odds against how often rungs resolved YES.
- **Auditable.** The CoinGecko inputs are recorded once, with every request and its time, in [`apps/web/src/data/replays.json`](apps/web/src/data/replays.json). The engine reruns on that record whenever a page renders. Where a replay has to differ from a live ladder (no past liquidity, so the pool is the one that traded most), the page says so.

![Launch replays: day-one values on a log scale, the calibration chart and each launch's outcome](docs/images/replays.png)

## How the CoinGecko API is used

All market data comes from CoinGecko's on-chain (GeckoTerminal) endpoints on Solana mainnet, through the official TypeScript SDK ([`packages/data`](packages/data)). The app credits "Data by CoinGecko API" wherever this data appears.

| Endpoint | What Prelist uses it for |
|---|---|
| `/onchain/networks/solana/tokens/{address}/pools` | Candidate pools for a token: filters to trusted quotes, picks the reference and backup pools, and decides whether a token has launched |
| `/onchain/networks/solana/pools/{address}` | Reference pool liquidity at settlement (a guard), the live spot price on ladder pages, and 5-minute snapshots |
| `/onchain/networks/solana/pools/{address}/ohlcv/minute` | Settlement: the minute closes for each TWAP, in the pool's own quote (`currency=token`), for the reference pool, the backup pool and SOL's pool |
| `/onchain/networks/solana/pools/{address}/ohlcv/hour` | Seven days of hourly closes for each new ladder's volatility, which sets its strikes and starting odds; in replays, finding each launch's first trade |
| `/onchain/networks/solana/tokens/{address}` | Total supply, for FDV |

Every request is stored with its endpoint, parameters and fetch time in the settlement's evidence record. Building replays also turned up data issues the rules already handle: some old pools carry a later re-index date as their creation time, SOL's main USDC pools have no minute history before 2026, and several pools quoted in unknown tokens report over $1B of liquidity.

## How Solana is used

- **Markets.** Every rung is a pm-AMM market on Solana devnet (program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`), created with an absolute end time and seeded with test USDC by the keeper. YES and NO are SPL tokens that wallets and other apps can read.
- **Trading.** Quotes are exact simulations of the swap against the live pool. Buys, sells and claims are built server-side, signed by the trader's wallet, and always carry a minimum output. Claims for many rungs are packed into as few transactions as fit.
- **Range bets.** YES on the lower strike and NO on the upper one ([market rules 6.2](docs/market-rules.md)), bought in one transaction so both legs fill or neither does. The quote simulates both swaps together, and the portfolio splits the single payment between the legs using what each rung's pool vault received.
- **Live forecast chart.** The market's median and middle 50%, read off the rung prices every 5 minutes by the keeper and every 5 seconds in the browser, drawn against the asset's price with each strike as a gridline.
- **Blinks.** Every ladder is a [Solana Action](https://github.com/solana-developers/solana-actions): `/actions.json` maps ladder pages to `/api/actions/ladder/[id]`, which returns the question, live odds and a strike, side and amount form, with a live image of the ladder. The POST builds the same sponsored trade as the app, funds a new wallet with test USDC first if it has none, and a chained callback records the fill for the portfolio. Devnet only (`solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1`). Each ladder's `/blink` page renders its Action with Dialect's open-source blink client and trades it with the connected wallet. Unfurling on X needs registration with Dialect, which is mainnet-oriented, so the Action is not registered yet.
- **Sponsored fees.** A sponsor key pays network fees and account rent, so a new wallet can trade with no SOL. It only signs transactions the app built.
- **Wallets.** A browser burner wallet, plus Phantom, Solflare and Backpack through Wallet Standard.
- **Settlement.** The keeper resolves each rung on-chain after the close; the program refuses resolution before the end time. The Pyth cross-check reads Pyth's on-chain SOL/USD account on mainnet once a minute during the window.
- **RPC.** [Helius](https://www.helius.dev) on devnet (markets, trades, transaction history for fills) and mainnet (Pyth). Only standard Solana RPC methods are used, so any full RPC works, and the API key stays on the server.

![A ladder's blink page: the Action rendered by Dialect's blink client, with live odds and the trade form](docs/images/blink.png)

## Why the pm-AMM

A ladder rung asks "will the price be above K at time T?", an outcome that moves like a random walk until T. The pm-AMM is built for exactly that: its liquidity shrinks with the square root of the time left, so a liquidity provider's expected loss is spread evenly over the market's life and can be budgeted in advance. That makes sponsor-funded ladders predictable to fund. Background: [Paradigm, pm-AMM (2024)](https://www.paradigm.xyz/writing/pm-amm).

## Architecture

```mermaid
flowchart LR
  CG[CoinGecko API] --> K[Keeper<br/>Railway]
  PY[Pyth on Solana mainnet] --> K
  K -- create, resolve --> AMM[pm-AMM markets<br/>Solana devnet]
  K -- ladders, evidence --> DB[(Neon Postgres)]
  W[Web app<br/>Vercel] --> DB
  W -- quotes, trades, claims --> AMM
  U[Trader's wallet] -- signs --> W
```

- **`packages/core`** holds every rule in [docs/market-rules.md](docs/market-rules.md) as pure functions: strikes, starting odds, liquidity split, TWAP, guards, resolution, the comparable-launch fit and calibration. No I/O.
- **The keeper** runs scheduled jobs: create ladders, sample Pyth, take snapshots, settle. Each settlement decision is saved before anything is resolved on-chain, and every job is safe to rerun after a crash.
- **The web app** reads ladders and evidence from Postgres and live prices from the pools.

More: [architecture](docs/architecture.md) · [product](docs/product.md) · [roadmap](docs/roadmap.md)

## Run it locally

Prerequisites: Node.js 22 or later, pnpm 11, a [Neon](https://neon.tech) Postgres database and a CoinGecko API key (a free demo key works).

```bash
git clone https://github.com/prelist-markets/prelist.git && cd prelist
pnpm install
cp .env.example .env.local
ln -s ../../.env.local apps/web/.env.local
```

Fill in `.env.local`: `DATABASE_URL`, a CoinGecko key and `PRELIST_KEEPER_PUBKEY` (below). Then create the tables:

```bash
pnpm --filter @prelist/db migrate
```

**Keeper key.** Create a devnet keypair (or use `solana-keygen new`). It is written to `apps/keeper/keeper-keypair.json`, which git ignores. Fund it with devnet SOL from [faucet.solana.com](https://faucet.solana.com) and get test USDC for seeding ladders:

```bash
pnpm --filter @prelist/keeper exec node -e "const {Keypair}=require('@solana/web3.js');const k=Keypair.generate();require('fs').writeFileSync('keeper-keypair.json',JSON.stringify([...k.secretKey]));console.log(k.publicKey.toBase58())"
curl -X POST https://pm-amm-devnet.vercel.app/api/faucet -H 'content-type: application/json' -d '{"wallet":"<keeper public key>"}'
```

In `.env.local`, set `PRELIST_KEEPER_PUBKEY` to the printed public key and `PRELIST_KEEPER_KEYPAIR=keeper-keypair.json` (keeper paths are relative to `apps/keeper`). Then start the keeper and the app in two terminals:

```bash
pnpm --filter @prelist/keeper start
```

```bash
pnpm --filter @prelist/web dev
```

Create a one-hour SOL ladder and open http://localhost:3000. The running keeper settles it at the close with no further action.

```bash
pnpm --filter @prelist/keeper create-ladder -- --minutes 60 --budget 60
```

Optional: `PRELIST_SPONSOR_KEYPAIR` (a second funded devnet key) lets wallets without SOL trade; `AUTO_CREATE=true` keeps a daily and a weekly (Friday) SOL ladder open. Every variable is described in [`.env.example`](.env.example).

## Tests

```bash
pnpm test        # 340 tests across all packages
pnpm typecheck
pnpm lint
```

`packages/core` (147 tests) covers every rule and edge case in the market rules, with reference values computed independently and randomized invariants. The data client is tested on recorded real CoinGecko responses, the database layer on an in-memory Postgres with the real migrations, and the replay engine is pinned to its recorded inputs.

## Repository layout

```
apps/
  web/        trading app, evidence, replays, operator page (Next.js)
  keeper/     ladder creation, Pyth sampling, settlement (Hono, Node.js)
packages/
  core/       ladder math and settlement rules (pure, fully tested)
  chain/      pm-AMM and Solana client
  data/       CoinGecko client
  db/         schema, migrations and queries (Drizzle)
docs/         product, architecture, market rules, roadmap
```

| Layer | Technology |
|---|---|
| Web app | Next.js, React, Tailwind CSS, shadcn/ui, TanStack Query |
| Keeper | Node.js, Hono, bundled with esbuild into one file |
| Data | Neon Postgres, Drizzle ORM |
| Chain | Solana, pm-AMM program and SDK, `@solana/web3.js`, Wallet Standard, Helius RPC |
| Market data | CoinGecko API, Pyth |
| Tooling | pnpm, Turborepo, TypeScript, Vitest, Biome |

## Status

Pre-release, built since 1 December 2026 and running on **Solana devnet** with test USDC, while prices track real mainnet data. By 6 December the keeper had opened 11 ladders (66 pm-AMM markets), and all 8 that closed settled on their own, with none held for review. Trading is still small: 13 recorded trades and claims from 7 wallets, all in test USDC. Known limits, each with a step on the [roadmap](docs/roadmap.md):

- The keeper resolves markets. Rules are fixed and every result is published with its inputs; an on-chain resolver comes next.
- The pm-AMM is unaudited. Prelist stays on devnet until audits and governance are in place.
- Total supply is read at settlement time from CoinGecko, which has no historical supply; replays read it today.

## Credits

- [pm-AMM](https://github.com/sparkfun-labs/pm-amm) by Predict (MIT), program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`
- Market data by [CoinGecko API](https://www.coingecko.com/en/api)
- Cross-check prices by [Pyth](https://www.pyth.network/)
