import { describe, expect, it } from "vitest";
import {
  formatChance,
  formatOdds,
  formatPercent,
  formatRatio,
  formatSettlementValue,
  formatShares,
  formatStrike,
  formatTokenAmount,
  formatTokenPrice,
  formatUsd,
  plainDecimal,
} from "./format";

const BAD = [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];

describe("missing values", () => {
  it("render as -- everywhere", () => {
    for (const v of BAD) {
      expect(formatUsd(v)).toBe("--");
      expect(formatTokenPrice(v)).toBe("--");
      expect(formatTokenAmount(v)).toBe("--");
      expect(formatPercent(v)).toBe("--");
      expect(formatRatio(v)).toBe("--");
      expect(formatOdds(v)).toBe("--");
      expect(formatChance(v)).toBe("--");
      expect(formatStrike(v)).toBe("--");
    }
  });
});

describe("formatUsd", () => {
  it.each([
    [0, "$0.00", "$0.00"],
    [0.004, "<$0.01", "<$0.01"],
    [1234.5, "$1.2K", "$1,234.50"],
    [1.52e12, "$1.5T", "$1,520,000,000,000.00"],
    [999_950, "$1M", "$999,950.00"],
    [25, "$25.00", "$25.00"],
  ])("%s → %s / %s", (raw, compact, detailed) => {
    expect(formatUsd(raw, { context: "compact" })).toBe(compact);
    expect(formatUsd(raw)).toBe(detailed);
  });

  it("signs deltas and never shows a signed zero", () => {
    expect(formatUsd(-0.004, { signed: true })).toBe("−<$0.01");
    expect(formatUsd(2.4, { signed: true })).toBe("+$2.40");
    expect(formatUsd(-0.4, { signed: true })).toBe("−$0.40");
    expect(formatUsd(-0.001)).toBe("−<$0.01");
    expect(formatUsd(-0)).toBe("$0.00");
  });

  it("rounds half away from zero on the decimal value", () => {
    expect(formatUsd(1.005)).toBe("$1.01");
    expect(formatUsd(-1.005)).toBe("−$1.01");
  });
});

describe("formatTokenPrice", () => {
  it.each([
    [84_000, "$84,000.00", "$84,000.00"],
    [142.1234, "$142", "$142.12"],
    [12.3456, "$12.3", "$12.346"],
    [0.1235, "$0.124", "$0.12350"],
    [0.00005835, "$0.0₄58", "$0.0₄5835"],
    [-0.00005835, "−$0.0₄58", "−$0.0₄5835"],
    [0, "$0.00", "$0.00"],
  ])("%s → %s / %s", (raw, compact, detailed) => {
    expect(formatTokenPrice(raw, "compact")).toBe(compact);
    expect(formatTokenPrice(raw, "detailed")).toBe(detailed);
  });

  it("recounts zeros after rounding (0.000099999 → 0.0001)", () => {
    expect(formatTokenPrice(0.000099999, "compact")).toBe("$0.0₃1");
  });
});

describe("formatTokenAmount", () => {
  it.each([
    [0, 84_000, "0", "0"],
    [1.23456789, 84_000, "1.234568", "1.23456789"],
    [0.00123456, 84_000, "0.001235", "0.00123456"],
    [25.62, 0.00005835, "25.6", "25.62"],
    [125_234.62, 0.00005835, "125.2K", "125,234.62"],
    [66.94, 1, "66.94", "66.94"],
  ])("%s at $%s → %s / %s", (raw, priceUsd, compact, detailed) => {
    expect(formatTokenAmount(raw, { priceUsd, context: "compact" })).toBe(compact);
    expect(formatTokenAmount(raw, { priceUsd, context: "detailed" })).toBe(detailed);
  });

  it("uses zero-subscript, then a tiny marker", () => {
    expect(formatTokenAmount(0.00005835, { priceUsd: 0.5, context: "compact" })).toBe("0.0₄58");
    expect(formatTokenAmount(-0.00005835, { priceUsd: 0.5 })).toBe("−0.0₄5835");
    expect(formatTokenAmount(0.004, { priceUsd: 1, context: "compact" })).toBe("<0.01");
  });

  it("falls back to 4 decimals without a price", () => {
    expect(formatTokenAmount(1.234567)).toBe("1.2346");
  });
});

describe("formatPercent", () => {
  it.each([
    [0, "0.00%", "0.00%"],
    [0.004, "<0.01%", "<0.01%"],
    [12.345, "12.35%", "12.35%"],
    [123.456, "123.5%", "123.5%"],
    [10_250.4, "10,250%", "10,250.4%"],
  ])("%s → %s / %s", (raw, compact, detailed) => {
    expect(formatPercent(raw, { context: "compact" })).toBe(compact);
    expect(formatPercent(raw)).toBe(detailed);
  });

  it("signs small deltas", () => {
    expect(formatPercent(-0.004, { signed: true })).toBe("−<0.01%");
    expect(formatPercent(0.043, { signed: true })).toBe("+0.04%");
  });
});

describe("formatRatio", () => {
  it.each([
    [0, "0x"],
    [0.004, "<0.01x"],
    [2.567, "2.57x"],
    [1250, "1,250x"],
  ])("%s → %s", (raw, text) => {
    expect(formatRatio(raw)).toBe(text);
  });
});

describe("odds and chance", () => {
  it("shows share prices in cents", () => {
    expect(formatOdds(0.36)).toBe("36¢");
    expect(formatOdds(0.366, "detailed")).toBe("36.6¢");
    expect(formatOdds(0.004)).toBe("<1¢");
    expect(formatOdds(0.996)).toBe(">99¢");
    expect(formatOdds(0)).toBe("0¢");
    expect(formatOdds(1)).toBe("100¢");
  });

  it("never rounds a live chance to 0% or 100%", () => {
    expect(formatChance(0.58)).toBe("58%");
    expect(formatChance(0.003)).toBe("<1%");
    expect(formatChance(0.997)).toBe(">99%");
  });
});

describe("formatStrike", () => {
  it("keeps every digit the rules set", () => {
    expect(formatStrike(67.05)).toBe("$67.05");
    expect(formatStrike(69)).toBe("$69.00");
    expect(formatStrike(1250)).toBe("$1,250.00");
    expect(formatStrike(0.4125)).toBe("$0.4125");
    expect(formatStrike(0.00001182)).toBe("$0.0₄1182");
  });

  it("abbreviates FDV strikes", () => {
    expect(formatStrike(250_000_000, "fdv")).toBe("$250M");
    expect(formatStrike(1_250_000_000, "fdv")).toBe("$1.25B");
  });
});

describe("plainDecimal", () => {
  it("never uses scientific notation", () => {
    expect(plainDecimal(0.00005835)).toBe("0.00005835");
    expect(plainDecimal(1e-7)).toBe("0.0000001");
    expect(plainDecimal(1.52e21)).toBe("1520000000000000000000");
    expect(plainDecimal(-67.5057)).toBe("-67.5057");
    expect(plainDecimal(-0)).toBe("0");
  });
});

describe("formatShares", () => {
  it("shows two decimals and never abbreviates", () => {
    expect(formatShares(32.538216)).toBe("32.54");
    expect(formatShares(12_345.6)).toBe("12,345.60");
    expect(formatShares(0.004)).toBe("<0.01");
    expect(formatShares(0)).toBe("0.00");
    expect(formatShares(null)).toBe("--");
  });
});

describe("formatSettlementValue", () => {
  it("keeps enough digits to compare with a strike", () => {
    expect(formatSettlementValue(67.50574860642608)).toBe("$67.5057");
    expect(formatSettlementValue(69.126)).toBe("$69.1260");
    expect(formatSettlementValue(0.41234567)).toBe("$0.412346");
    expect(formatSettlementValue(0.00001182345)).toBe("$0.0₄118235");
  });
});
