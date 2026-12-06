/**
 * Constants from docs/market-rules.md. A ladder records the rule version it
 * was created under; changing any value here requires a new version.
 */
export const RULES = {
  version: 3,

  /** Seconds in a 365-day year, used to express horizons in years. */
  secondsPerYear: 31_536_000,
  /** Hourly returns per year; markets trade every hour. */
  hoursPerYear: 8_760,

  priceLadder: {
    zScores: [-1.5, -0.8, -0.25, 0.25, 0.8, 1.5],
    tickDivisor: 10,
    twapWindowSeconds: 5 * 60,
  },

  launchLadder: {
    quantiles: [0.1, 0.25, 0.45, 0.65, 0.8, 0.92],
    twapWindowSeconds: 30 * 60,
    /** Launch pools start small; a price ladder's floor would exclude most long-tail launches. */
    minPoolLiquidityUsd: 10_000,
  },

  /**
   * Minimum time between planning a ladder and its close. The pm-AMM requires
   * end_ts > now + 300 at execution; the extra lead absorbs network latency.
   */
  minLeadSeconds: 600,
  minStrikes: 4,
  probabilityBounds: { min: 0.02, max: 0.98 },
  liquidityWeights: { nearMedian: 1.5, other: 1 },

  settlement: {
    hourUtc: 16,
    weeklyDayUtc: 5,
    lookbackSeconds: 60 * 60,
    minCoverage: 0.5,
    /** Price ladders; launch ladders use launchLadder.minPoolLiquidityUsd. */
    minPoolLiquidityUsd: 50_000,
    retryIntervalSeconds: 5 * 60,
    retryWindowSeconds: 60 * 60,
    crossCheckMaxDiff: 0.005,
    crossCheckWaitSeconds: 10 * 60,
  },

  comps: {
    minSegmentSize: 15,
  },

  /** Counter-tokens a trusted pool may pair with (market rules 4.3), Solana mainnet mints. */
  trustedQuotes: {
    usd: [
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
      "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
    ],
    sol: "So11111111111111111111111111111111111111112", // wrapped SOL, launch ladders only
  },
} as const;
