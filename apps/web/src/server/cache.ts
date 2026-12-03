import "server-only";

/**
 * Per-instance memo with a time to live, sharing one in-flight request between callers.
 * Keeps many viewers polling the same ladder down to one RPC or CoinGecko call per window.
 * Failures are not cached.
 */
export function memo<Args extends unknown[], Value>(
  ttlMs: number,
  key: (...args: Args) => string,
  load: (...args: Args) => Promise<Value>,
): (...args: Args) => Promise<Value> {
  const entries = new Map<string, { at: number; value: Promise<Value> }>();
  return (...args) => {
    const k = key(...args);
    const now = Date.now();
    const hit = entries.get(k);
    if (hit && now - hit.at < ttlMs) return hit.value;
    const value = load(...args);
    entries.set(k, { at: now, value });
    value.catch(() => {
      if (entries.get(k)?.value === value) entries.delete(k);
    });
    if (entries.size > 500) {
      for (const [old, entry] of entries) if (now - entry.at >= ttlMs) entries.delete(old);
    }
    return value;
  };
}
