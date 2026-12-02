const TICK_MANTISSAS = [1, 2, 2.5, 5] as const;
const STRIKE_MANTISSAS = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 10] as const;

/** Removes binary floating-point noise, e.g. 0.30000000000000004 → 0.3. */
export function clean(value: number): number {
  return Number(value.toPrecision(12));
}

/** Exact decimal exponent k such that 10^k ≤ value < 10^(k+1). */
export function decimalExponent(value: number): number {
  if (!(value > 0) || !Number.isFinite(value)) {
    throw new RangeError(`expected a positive finite number, got ${value}`);
  }
  let k = Math.floor(Math.log10(value));
  if (clean(10 ** (k + 1)) <= value) k += 1;
  if (clean(10 ** k) > value) k -= 1;
  return k;
}

/** Largest value in {1, 2, 2.5, 5} × 10^k that is ≤ value. */
export function niceFloor(value: number): number {
  const k = decimalExponent(value);
  for (let i = TICK_MANTISSAS.length - 1; i >= 0; i--) {
    const candidate = clean((TICK_MANTISSAS[i] as number) * 10 ** k);
    if (candidate <= value) return candidate;
  }
  return clean(10 ** k);
}

/** Next smaller value in the {1, 2, 2.5, 5} × 10^k sequence. */
export function niceStepDown(tick: number): number {
  const k = decimalExponent(tick);
  const mantissa = clean(tick / 10 ** k);
  const index = TICK_MANTISSAS.indexOf(mantissa as (typeof TICK_MANTISSAS)[number]);
  if (index === -1) throw new RangeError(`${tick} is not a nice tick`);
  if (index === 0) return clean(5 * 10 ** (k - 1));
  return clean((TICK_MANTISSAS[index - 1] as number) * 10 ** k);
}

/** Rounds to the nearest multiple of tick, half away from zero. */
export function roundToTick(value: number, tick: number): number {
  return clean(Math.round(value / tick) * tick);
}

/** Rounds to the nearest value in {1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5} × 10^k, measured in log space. */
export function roundToNiceMantissa(value: number): number {
  const k = decimalExponent(value);
  const logValue = Math.log(value);
  let best = clean(10 ** k);
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const mantissa of STRIKE_MANTISSAS) {
    const candidate = clean(mantissa * 10 ** k);
    const distance = Math.abs(logValue - Math.log(candidate));
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

/** Rounds to the given number of significant figures. */
export function roundSignificant(value: number, digits: number): number {
  return Number(value.toPrecision(digits));
}
