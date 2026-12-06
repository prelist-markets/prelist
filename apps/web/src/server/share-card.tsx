import "server-only";
import type { ReactElement } from "react";
import { formatChance } from "@/lib/format";
import { type LadderView, type LiveState, ladderQuestion, strikeFormat } from "@/lib/ladder";
import { formatUtc } from "@/lib/time";

// Signal's dark tokens, inlined: the image renderer has no CSS variables.
export const SHARE = {
  bg: "#0a0d12",
  panel: "#10151d",
  line: "#1e2733",
  track: "#1a222d",
  fg: "#e6eaf0",
  muted: "#8a96a8",
  yes: "#3cc8e6",
  no: "#e9a23b",
} as const;

export const SHARE_SIZE = { width: 1200, height: 630 } as const;

/** The three-rung mark, shortest on top. */
export function ShareLogo({ scale = 1 }: { scale?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14 * scale }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 * scale }}>
        <div
          style={{ width: 14 * scale, height: 6 * scale, borderRadius: 2, background: SHARE.yes }}
        />
        <div
          style={{ width: 22 * scale, height: 6 * scale, borderRadius: 2, background: SHARE.yes }}
        />
        <div
          style={{ width: 30 * scale, height: 6 * scale, borderRadius: 2, background: SHARE.yes }}
        />
      </div>
      <div style={{ fontSize: 30 * scale, fontWeight: 600, color: SHARE.fg }}>prelist</div>
    </div>
  );
}

/**
 * A ladder as a link preview (1200×630): the question on the left, live odds on the right,
 * highest strike on top. X, Telegram and Discord show this when the ladder link is shared.
 */
export function LadderShareCard({
  ladder,
  live,
}: {
  ladder: LadderView;
  live: LiveState | null;
}): ReactElement {
  const fmt = strikeFormat(ladder.kind);
  const rungs = ladder.rungs
    .map((rung, i) => ({
      strike: rung.strike,
      price: live?.rungs[i]?.yesPrice ?? null,
      outcome: rung.outcome,
    }))
    .reverse();
  return (
    <div
      style={{
        ...SHARE_SIZE,
        display: "flex",
        background: SHARE.bg,
        color: SHARE.fg,
        padding: 56,
        gap: 48,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", width: 480 }}>
        <ShareLogo />
        <div
          style={{
            display: "flex",
            marginTop: 52,
            fontSize: 52,
            lineHeight: 1.08,
            letterSpacing: -1.5,
          }}
        >
          {ladderQuestion(ladder)}
        </div>
        <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", fontSize: 22, color: SHARE.muted }}>
            {`Buy YES or NO at each rung. Settles ${formatUtc(ladder.settleTime)}.`}
          </div>
          <div style={{ fontSize: 20, color: SHARE.muted }}>Solana devnet · free test USDC</div>
        </div>
      </div>
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          background: SHARE.panel,
          border: `1px solid ${SHARE.line}`,
          borderRadius: 20,
          padding: "28px 32px",
          gap: 4,
        }}
      >
        <div style={{ display: "flex", fontSize: 20, color: SHARE.muted, paddingBottom: 10 }}>
          {ladder.kind === "launch" ? "Chance the FDV ends above" : "Chance it settles above"}
        </div>
        {rungs.map((rung) => (
          <div
            key={rung.strike}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 20,
              padding: "9px 0",
              fontSize: 26,
            }}
          >
            <div style={{ width: 120, color: SHARE.muted }}>{fmt.strike(rung.strike)}</div>
            <div
              style={{
                display: "flex",
                flex: 1,
                height: 14,
                borderRadius: 7,
                background: SHARE.track,
              }}
            >
              {rung.price !== null ? (
                <div
                  style={{
                    width: `${Math.max(2, rung.price * 100)}%`,
                    height: 14,
                    borderRadius: 7,
                    background: SHARE.yes,
                    opacity: rung.price >= 0.5 ? 1 : 0.6,
                  }}
                />
              ) : null}
            </div>
            <div
              style={{
                width: 80,
                display: "flex",
                justifyContent: "flex-end",
                color:
                  rung.outcome === "NO" ? SHARE.no : rung.outcome === "YES" ? SHARE.yes : SHARE.fg,
              }}
            >
              {rung.price !== null ? formatChance(rung.price) : (rung.outcome ?? "—")}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
