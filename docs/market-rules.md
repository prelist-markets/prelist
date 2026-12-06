# Market rules and math

This document is the contract between Prelist and its traders. Every ladder is created under a versioned rule set (`ruleVersion`). Rules are fixed when a ladder opens and never change for that ladder.

## 1. Notation

| Symbol | Meaning |
|---|---|
| `T` | Settlement time of a ladder (UTC) |
| `K₁ < K₂ < … < Kₙ` | Strikes of a ladder's rungs |
| `V` | Settlement value: a price or an FDV, in USD |
| `pᵢ` | Marginal YES price of rung `i`, in `[0, 1]` |
| `Φ`, `Φ⁻¹` | Standard normal CDF and its inverse |
| `S` | Reference spot price when a price ladder is created |
| `σ` | Annualised volatility |
| `h` | Time from creation to `T`, in years (`seconds / 31,536,000`) |

## 2. Rungs

Each rung is an independent binary market on the pm-AMM, collateralised in USDC.

- **Question:** "Is `V` greater than `Kᵢ`?"
- **YES** pays 1 USDC if `V > Kᵢ`. **NO** pays 1 USDC if `V ≤ Kᵢ`.
- A value exactly equal to a strike resolves **NO**.

### pm-AMM constraints the rules depend on

- Trading stops at a market's end time, and the market can be resolved only after it, by its authority. **Every rung's end time equals `T`.** A later end time would let people trade after the answer is known.
- Starting prices must be within 100–9,900 basis points, and a market's end time must be more than 300 seconds after its creation.
- Resolution is checked against the on-chain clock, which can trail wall-clock time. A resolve rejected as "not expired" is retried.
- Each swap pays a 2% fee on its USDC leg. YES↔NO swaps, complete-set redemptions and claims are fee-free.
- Grouped markets must open at equal odds. Ladders therefore use independent markets, linked by Prelist.

## 3. Ladder types

### 3.1 Price ladder
- **Question:** "Will `ASSET` trade above `Kᵢ` at `T`?"
- **Schedule:** daily ladders settle at 16:00 UTC. Weekly ladders settle on Fridays at 16:00 UTC and open up to a week ahead. An asset has one ladder per close, so on Fridays the weekly ladder is also that day's ladder. A ladder planned less than 10 minutes before a close settles at the following close. The pm-AMM requires more than 300 seconds between a market's creation and its end time, and the extra lead absorbs network delay.
- **Reference pool:** the asset's deepest trusted pool quoted in USDC or USDT (section 4.3), chosen when the ladder opens and named in its rules.
- **Cross-check source:** the asset's Pyth USD feed, named in its rules when one exists.
- **Settlement value:** `V = TWAP(reference pool, [T − 5 min, T))` (section 4.1).

### 3.2 Launch ladder
- **Question:** "Will `TOKEN`'s FDV be above `Kᵢ` one day after launch?"
- **Eligibility:** the launch time `T₀` must be publicly announced before the ladder opens.
- **Settlement time:** `T` = 16:00 UTC on the calendar day after `T₀`.
- **Reference pool:** the token's deepest trusted pool quoted in USDC, USDT or SOL (section 4.3), chosen at `T`.
- **Settlement value:** `V = TWAP(reference pool, [T − 30 min, T)) × S_total` (section 4.2).
- **Not launched by `T`:** if the token has no trusted pool created before `T`, every rung resolves NO. This is stated in the rules before trading opens.

## 4. Settlement

### 4.1 Time-weighted average price

Inputs: a pool, a window `[A, B)` whose length is a whole number of minutes, and the pool's 1-minute candles priced in the pool's other token, which is the pool's own exchange rate. Each candle covers `[t, t + 60 s)` and its close is the last trade in that minute. Candles converted to USD by a data provider are never used: that conversion multiplies the pool's rate by the provider's own price for the other token, which nobody can recompute.

1. Build the minute grid `mₖ = A + 60k` for `k = 0 … (B − A)/60 − 1`.
2. For each `mₖ`, take the close of the candle covering `[mₖ, mₖ + 60 s)`. If no trade happened in that minute, carry forward the most recent earlier close, looking back at most 60 minutes before `A`.
3. `TWAP = (1/N) · Σ priceₖ` over the `N` grid minutes. Equal weights make this a time-weighted average, because every minute has the same length.
4. **Coverage** = minutes with an actual candle ÷ `N`. The TWAP is **valid** only if coverage ≥ 50% and no grid minute is left without a price.
5. **In USD.** USDC and USDT count as exactly $1 (section 4.3), so a pool against either gives its TWAP in USD directly. A pool against SOL (launch ladders only) gives a TWAP in SOL, converted as `TWAP × TWAP_SOL`, where `TWAP_SOL` is the TWAP over the same window of SOL's reference pool: the deepest SOL pool against USDC or USDT. The result is valid only if both TWAPs are valid, and its coverage is the lower of the two.

### 4.2 FDV

`FDV = TWAP × S_total`, where `S_total` is the token's total supply in whole tokens (raw supply ÷ 10^decimals), read at `T`.

### 4.3 Guards and fallbacks

Every price used to settle names its pool or feed, has a timestamp for each input, and can be recomputed by anyone. A price without these (for example an API's opaque "token price") is never used.

**Trusted pool:** a pool pairing the token with USDC or USDT, or, for launch ladders, with SOL. A pool's liquidity is valued from both of its sides, so a pool against an unknown token can report any liquidity it likes; only pools against these assets are considered.

**Stablecoins:** USDC and USDT are counted at $1. On a price ladder, a stablecoin trading more than 0.5% away from $1 shows up as a cross-check difference against the asset's Pyth USD feed, which sends the ladder to manual review. When the cross-check is a backup pool, or on a launch ladder, a depeg isn't detected this way; the evidence names each pool's other token so anyone can check.

**Minimum liquidity:** $50,000 for price ladders and $10,000 for launch ladders. A new token's pools start small, and a higher floor would exclude most of the launches Prelist exists to price. A thinner pool is cheaper to move; the evidence names the reference pool, its liquidity and every candle, so anyone can check the window against the token's other pools.

**Backup pool:** the deepest trusted pool other than the reference pool with at least the minimum liquidity. Its value is its TWAP over the same window, computed as in section 4.1.

**Cross-check (price ladders):** the mean of the ladder's Pyth feed prices at the end of each grid minute (`mₖ + 60 s`). If the ladder has no Pyth feed, or Pyth is unavailable, the backup pool's TWAP is used. If neither is available, the cross-check is skipped and the evidence says so. A cross-check never compares a source with itself.

| Condition at `T` | Action |
|---|---|
| Token not launched (launch ladder) | Resolve every rung NO. |
| Reference pool liquidity below the minimum, or unknown | Use the backup pool's TWAP and record the fallback. If there is no valid backup TWAP, retry every 5 minutes for up to 60 minutes, then escalate to manual review. |
| Reference TWAP invalid (coverage below 50%) or candles unavailable | Retry every 5 minutes for up to 60 minutes, then use the backup pool's TWAP. If that is also unavailable, escalate to manual review with published reasoning. |
| Cross-check differs by more than 0.5% (price ladders) | Wait 10 minutes and refetch. If the difference remains, escalate to manual review before resolving. |
| Total supply unavailable (launch ladder) | Escalate to manual review. |

Checks run in the order above. Retries are counted from `T`. Liquidity is read when settlement runs.

### 4.4 Resolution

For each rung `i`: resolve **YES** if `V > Kᵢ`, otherwise **NO**.

Resolution is idempotent: a rung that is already resolved is skipped.

## 5. Building a ladder

### 5.1 Price ladder strikes

1. **Volatility.** `σ` is the sample standard deviation of hourly log returns over the last 30 days (720 returns), multiplied by `√8760`. Markets trade every hour of the year.
2. **Raw strikes.** `Kᵢ = S · exp(zᵢ · σ · √h)` for `z = (−1.5, −0.8, −0.25, 0.25, 0.8, 1.5)`.
3. **Tick.** `tick = niceFloor((K₆ − K₁) / 10)`, where `niceFloor(x)` is the largest value in `{1, 2, 2.5, 5} × 10ᵏ` that is ≤ `x`.
4. **Round.** Round each strike to the nearest multiple of `tick` and remove duplicates.
5. If fewer than 4 strikes remain, step `tick` down to the next smaller nice value and repeat from step 4.

Example: `S = $150`, `σ = 60%`, one day. Then `σ√h ≈ 3.14%`, the raw strikes span $143.1 to $157.2, and `tick = 1`. The ladder is $143, $146, $149, $151, $154, $157.

### 5.2 Launch ladder strikes

FDV is modelled as log-normal with median `m` and log-spread `s` (section 7).

1. **Quantiles.** `K_q = m · exp(s · Φ⁻¹(q))` for `q = (0.10, 0.25, 0.45, 0.65, 0.80, 0.92)`.
2. **Round.** Round each strike to the nearest value in `{1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5} × 10ᵏ`, measured in log space, then remove duplicates.
3. If fewer than 4 strikes remain, round the raw strikes to 2 significant figures instead, then to 3. If 4 distinct strikes still can't be formed, the spread is too narrow and the ladder is not created.

### 5.3 Starting odds

The starting YES price is the model probability that `V > K`:

- **Price ladders** (log-normal, zero drift): `P(V > K) = Φ( (ln(S/K) − σ²h/2) / (σ√h) )`
- **Launch ladders:** `P(V > K) = Φ( (ln m − ln K) / s )`

Each probability is clamped to `[0.02, 0.98]`, and `initialPriceBps = round(P × 10,000)`.

Odds fall as strikes rise, because both formulas decrease in `K`.

### 5.4 Liquidity

Liquidity is split across rungs with weight 1.5 for the two rungs nearest the model median (in log distance) and 1.0 for the rest.
- The model median is `S · exp(−σ²h/2)` for price ladders and `m` for launch ladders.
- Amounts are whole USDC base units. Any remainder from rounding down goes one unit at a time to the rungs nearest the median, so the parts always sum to the budget.

The pm-AMM sizes each pool from the deposit at its starting price.

## 6. Reading a ladder

### 6.1 Implied distribution
Using marginal YES prices (from pool reserves, before fees):

- `P(V ≤ K₁) = 1 − p₁`
- `P(Kᵢ < V ≤ Kᵢ₊₁) = pᵢ − pᵢ₊₁`
- `P(V > Kₙ) = pₙ`

If any `pᵢ < pᵢ₊₁`, the prices are out of order. The distribution is not shown; the raw prices are shown with a warning.

### 6.2 Positions built from rungs

| Position | Legs | Payout per unit | Cost per unit (before fees) |
|---|---|---|---|
| Above `Kᵢ` | YES on `Kᵢ` | 1 if `V > Kᵢ` | `pᵢ` |
| Protection below `Kᵢ` | NO on `Kᵢ` | 1 if `V ≤ Kᵢ` | `1 − pᵢ` |
| Range `(Kᵢ, Kⱼ]`, `i < j` | YES on `Kᵢ` + NO on `Kⱼ` | 2 inside the range, 1 outside | `pᵢ + 1 − pⱼ` |

The range position always returns at least 1, so its net exposure is `pᵢ − pⱼ` for a payout of 1 inside the range. The extra 1 USDC per unit stays locked until settlement.

## 7. Comparable-launch model

Starting odds for launch ladders come from comparable past launches.

- **Universe:** Solana tokens whose first pool was created in the last 12 months, with top-pool liquidity of at least $100,000 one day after launch. Stablecoins, liquid staking tokens and wrapped assets are excluded. Memecoins form their own segment.
- **Day-one FDV of each comp:** computed with the same method as section 4.2, at 16:00 UTC on the day after its first pool was created.
- **Fit:** `μ̂ = mean(ln FDVⱼ)` and `ŝ = stdev(ln FDVⱼ)` (sample). Then `m = exp(μ̂)` and `s = ŝ`.
- **Segments:** a segment (category or launchpad) is used only if it has at least 15 comps; otherwise all comps are used.
- **Sale-price model:** when a public sale sets the token's price, the model fits the ratio `r = day-one price ÷ sale price` instead of FDV, over at least 10 past sales on the same launchpad, with the day-one price taken as the mean of the last 30 one-minute closes before 16:00 UTC on the day after each token's first pool, in its deepest USDC pool. This is a starting-odds estimate; settlement always uses section 4. Then `m = sale FDV × exp(mean(ln r))` and `s = stdev(ln r)` (sample). The liquidity floor above doesn't apply here: small sales are the comparable set. The ladder records every comp and its ratio.
- **Known approximation:** supply is read today, not at each comp's launch. The evidence records this.

## 8. Calibration

Ladder prices are measured against outcomes.

- **Snapshot:** each rung's marginal YES price at the midpoint of its trading life.
- **Brier score:** `(1/N) · Σ (pᵢ − oᵢ)²`, where `oᵢ` is 1 if the rung resolved YES and 0 otherwise. Lower is better.
- **Reliability:** rungs are grouped into ten probability bins, and each bin's average price is compared with its observed YES rate.

## 9. Evidence record

Every settlement stores:

```json
{
  "ladderId": "…",
  "ruleVersion": "price-2",
  "settleTime": "2026-12-11T16:00:00Z",
  "value": { "usd": 150.42, "method": "twap-5m", "coverage": 1.0 },
  "inputs": {
    "pool": "…", "referenceQuote": "<USDC mint>", "candles": [],
    "backupPool": "…", "backupQuote": "<USDT mint>", "backupCandles": [],
    "solUsdPool": null, "solUsdCandles": [],
    "totalSupply": null, "poolLiquidityUsd": 0
  },
  "sources": [{ "endpoint": "…", "params": {}, "fetchedAt": "…" }],
  "checks": { "crossCheckSource": "pyth", "crossCheckDiffPct": 0.08, "fallback": null, "manualReview": false },
  "rungs": [{ "strike": 149, "outcome": "YES", "signature": "…" }]
}
```

## 10. Edge cases

Each case is a required unit test.

| # | Case | Expected result |
|---|---|---|
| 1 | `V` exactly equals a strike | That rung resolves NO |
| 2 | Some minutes in the window have no trades | Carry forward the last close; TWAP valid while coverage ≥ 50% |
| 3 | Coverage below 50% | Retry, then backup pool TWAP, then manual review |
| 4 | Reference pool below the minimum liquidity ($50,000 price, $10,000 launch) | Backup pool TWAP, recorded as a fallback |
| 5 | Token not launched by `T` | Every rung NO |
| 6 | Cross-check differs by more than 0.5% | Refetch after 10 minutes; flag for review |
| 7 | Settlement job restarts midway | Already-resolved rungs are skipped; no double resolution |
| 8 | Strike rounding creates duplicates | Duplicates removed; at least 4 strikes remain |
| 9 | Launch is postponed after the ladder opens | The published rule applies: NO if not launched by `T` |
| 10 | Rung prices out of order | Distribution hidden; warning shown |
| 11 | Model probability outside `[0.02, 0.98]` | Clamped before conversion to basis points |
| 12 | Settled from the backup pool, and the backup pool is the only cross-check | Cross-check skipped and recorded; never compared with itself |
| 13 | A pool against an untrusted token reports the most liquidity | Ignored; only trusted pools are considered |
| 14 | A launch ladder's pool is priced in SOL | Converted with the TWAP of SOL's reference pool over the same window; invalid if that TWAP is missing or invalid |

## 11. Rule versions

| Version | Date | Change |
|---|---|---|
| 1 | 2 Dec 2026 | First rule set. |
| 2 | 4 Dec 2026 | Candles are read in each pool's other token (section 4.1) instead of a data provider's USD conversion, which mixes in the provider's own stablecoin price: on 3 Dec it valued USDC at $1.0019 for one minute. SOL-priced pools are converted with SOL's reference pool (4.1, step 5). Stablecoin handling is stated in 4.3. Every ladder opened under version 1 was a devnet test ladder and has settled. |
| 3 | 6 Dec 2026 | Launch ladders need $10,000 of reference-pool liquidity instead of $50,000 (section 4.3), so small launches settle from their own pools. Launch ladders for tokens with a public sale price use the sale-price model (section 7). Price ladders are unchanged. No launch ladder had opened before this version. |
