import { describe, expect, it } from "vitest";
import { phi, phiInverse } from "./normal";

// Reference values from Python's statistics.NormalDist.
describe("phi", () => {
  it.each([
    [-3, 0.0013498980316301035],
    [-1.5, 0.06680720126885809],
    [-0.25, 0.4012936743170763],
    [0, 0.5],
    [0.5, 0.6914624612740131],
    [1.96, 0.9750021048517796],
    [3, 0.9986501019683699],
  ])("phi(%d)", (x, expected) => {
    expect(phi(x)).toBeCloseTo(expected, 14);
  });
});

describe("phiInverse", () => {
  it.each([
    [0.1, -1.2815515655446008],
    [0.25, -0.6744897501960817],
    [0.45, -0.125661346855074],
    [0.65, 0.3853204664075676],
    [0.8, 0.8416212335729144],
    [0.92, 1.4050715603096327],
    [0.975, 1.9599639845400536],
  ])("phiInverse(%d)", (p, expected) => {
    expect(phiInverse(p)).toBeCloseTo(expected, 12);
  });

  it("round-trips through phi", () => {
    for (const p of [0.001, 0.2, 0.5, 0.73, 0.999]) {
      expect(phi(phiInverse(p))).toBeCloseTo(p, 12);
    }
  });

  it.each([0, 1, -0.1, 1.1, Number.NaN])("rejects %d", (p) => {
    expect(() => phiInverse(p)).toThrow(RangeError);
  });
});
