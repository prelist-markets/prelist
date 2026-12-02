import { describe, expect, it } from "vitest";
import {
  decimalExponent,
  niceFloor,
  niceStepDown,
  roundSignificant,
  roundToNiceMantissa,
  roundToTick,
} from "./round";

describe("decimalExponent", () => {
  it.each([
    [1, 0],
    [9.99, 0],
    [10, 1],
    [1000, 3],
    [999.999, 2],
    [0.001, -3],
    [0.0099, -3],
  ])("decimalExponent(%d) = %d", (value, expected) => {
    expect(decimalExponent(value)).toBe(expected);
  });

  it.each([0, -1, Number.POSITIVE_INFINITY, Number.NaN])("rejects %d", (value) => {
    expect(() => decimalExponent(value)).toThrow(RangeError);
  });
});

describe("niceFloor", () => {
  it.each([
    [1.41, 1],
    [1.99, 1],
    [2, 2],
    [2.4, 2],
    [2.5, 2.5],
    [4.99, 2.5],
    [5, 5],
    [9.9, 5],
    [10, 10],
    [0.37, 0.25],
    [0.0612, 0.05],
    [1234, 1000],
  ])("niceFloor(%d) = %d", (value, expected) => {
    expect(niceFloor(value)).toBe(expected);
  });
});

describe("niceStepDown", () => {
  it.each([
    [5, 2.5],
    [2.5, 2],
    [2, 1],
    [1, 0.5],
    [0.5, 0.25],
    [100, 50],
  ])("niceStepDown(%d) = %d", (tick, expected) => {
    expect(niceStepDown(tick)).toBe(expected);
  });

  it("rejects ticks outside the sequence", () => {
    expect(() => niceStepDown(3)).toThrow(RangeError);
  });
});

describe("roundToTick", () => {
  it("rounds to the nearest multiple without float noise", () => {
    expect(roundToTick(146.27829621811978, 1)).toBe(146);
    expect(roundToTick(0.30000000000000004, 0.1)).toBe(0.3);
    expect(roundToTick(1.23456, 0.05)).toBe(1.25);
  });

  it("rounds halves up for positive values", () => {
    expect(roundToTick(146.5, 1)).toBe(147);
    expect(roundToTick(2.5, 5)).toBe(5);
  });
});

describe("roundToNiceMantissa", () => {
  it.each([
    [78_890_790, 75_000_000],
    [136_240_300, 125_000_000],
    [223_266_400, 200_000_000],
    [353_629_400, 400_000_000],
    [533_212_500, 500_000_000],
    [885_387_400, 1_000_000_000],
  ])("roundToNiceMantissa(%d) = %d", (value, expected) => {
    expect(roundToNiceMantissa(value)).toBe(expected);
  });
});

describe("roundSignificant", () => {
  it("rounds to significant figures", () => {
    expect(roundSignificant(136_240_300, 2)).toBe(140_000_000);
    expect(roundSignificant(136_240_300, 3)).toBe(136_000_000);
  });
});
