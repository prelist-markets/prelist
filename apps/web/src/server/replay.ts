import "server-only";
import type { ReplayInputs } from "@prelist/data";
import recorded from "@/data/replays.json";
import { type ReplaySummary, summarizeReplays } from "@/lib/replay";

const inputs = recorded as unknown as ReplayInputs[];
let summary: ReplaySummary | null = null;

/** Every replay, recomputed from the committed record once per server instance. */
export function getReplays(): ReplaySummary {
  summary ??= summarizeReplays(inputs);
  return summary;
}

export function replaySlug(symbol: string): string {
  return symbol.toLowerCase();
}

export function getReplay(slug: string) {
  const all = getReplays();
  const result = all.results.find((r) => replaySlug(r.symbol) === slug);
  if (!result) return null;
  const record = inputs.find((r) => r.mint === result.mint) as ReplayInputs;
  return { result, record, ladder: all.ladders.get(result.mint) ?? null };
}
