import { describe, expect, it } from "vitest";
import { forecastBand, impliedQuantile } from "./forecast";

const STRIKES = [50, 52, 54, 56, 58, 60];
// P(V > K): falls as the strike rises.
const YES = [0.95, 0.85, 0.6, 0.4, 0.15, 0.05];

describe("impliedQuantile", () => {
  it("interpolates the median between the rungs around 50%", () => {
    // CDF 0.4 at $54 and 0.6 at $56, so 0.5 sits halfway: $55.
    expect(impliedQuantile(STRIKES, YES, 0.5)).toBeCloseTo(55, 10);
  });

  it("returns a strike exactly when the CDF hits it", () => {
    expect(impliedQuantile(STRIKES, YES, 0.4)).toBeCloseTo(54, 10);
  });

  it("can't read beyond the outermost rungs", () => {
    expect(impliedQuantile(STRIKES, YES, 0.02)).toBeNull();
    expect(impliedQuantile(STRIKES, YES, 0.97)).toBeNull();
  });

  it("refuses prices out of order", () => {
    expect(impliedQuantile(STRIKES, [0.95, 0.85, 0.6, 0.7, 0.15, 0.05], 0.5)).toBeNull();
  });

  it("takes the midpoint when two rungs share a price", () => {
    expect(impliedQuantile([10, 20], [0.5, 0.5], 0.5)).toBeCloseTo(15, 10);
  });

  it("interpolates FDVs in log space", () => {
    // Halfway between $100K and $1M in log space is $316K.
    expect(impliedQuantile([100_000, 1_000_000], [0.75, 0.25], 0.5, "log")).toBeCloseTo(
      Math.sqrt(1e11),
      4,
    );
  });

  it("rejects mismatched inputs", () => {
    expect(impliedQuantile([1, 2], [0.5], 0.5)).toBeNull();
    expect(impliedQuantile([1], [0.5], 0.5)).toBeNull();
  });
});

describe("forecastBand", () => {
  it("orders the quartiles around the median", () => {
    const band = forecastBand(STRIKES, YES);
    expect(band).not.toBeNull();
    expect(band?.low).toBeLessThan(band?.mid as number);
    expect(band?.mid).toBeLessThan(band?.high as number);
  });
});
