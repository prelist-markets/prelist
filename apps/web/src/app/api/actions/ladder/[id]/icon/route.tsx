import { ImageResponse } from "next/og";
import { formatChance } from "@/lib/format";
import { ladderQuestion, ladderSubject, strikeFormat } from "@/lib/ladder";
import { formatUtc } from "@/lib/time";
import { getLadderView, getLiveState } from "@/server/ladders";

// Signal's dark tokens, inlined: the image renderer has no CSS variables.
const BG = "#0a0d12";
const PANEL = "#10151d";
const LINE = "#1e2733";
const TRACK = "#1a222d";
const FG = "#e6eaf0";
const MUTED = "#8a96a8";
const YES = "#3cc8e6";
const NO = "#e9a23b";

const SIZE = 600;

type Context = { params: Promise<{ id: string }> };

/** The blink's image: the ladder's question and live odds, highest strike on top. */
export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  const ladder = await getLadderView(id);
  if (!ladder) return new Response("Not found", { status: 404 });
  const live = await getLiveState(ladder).catch(() => null);
  const rungs = ladder.rungs
    .map((rung, i) => ({
      strike: rung.strike,
      price: live?.rungs[i]?.yesPrice ?? null,
      outcome: rung.outcome,
    }))
    .reverse();

  return new ImageResponse(
    <div
      style={{
        width: SIZE,
        height: SIZE,
        display: "flex",
        flexDirection: "column",
        background: BG,
        padding: 40,
        color: FG,
        fontSize: 20,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ width: 12, height: 5, borderRadius: 2, background: YES }} />
          <div style={{ width: 20, height: 5, borderRadius: 2, background: YES }} />
          <div style={{ width: 28, height: 5, borderRadius: 2, background: YES }} />
        </div>
        <div style={{ fontSize: 24, fontWeight: 600 }}>prelist</div>
        <div style={{ marginLeft: "auto", fontSize: 16, color: MUTED }}>Solana devnet</div>
      </div>

      <div style={{ marginTop: 28, fontSize: 34, lineHeight: 1.15, letterSpacing: -1 }}>
        {ladderQuestion(ladder)}
      </div>

      <div
        style={{
          marginTop: "auto",
          display: "flex",
          flexDirection: "column",
          background: PANEL,
          border: `1px solid ${LINE}`,
          borderRadius: 16,
          padding: "14px 20px",
        }}
      >
        <div style={{ display: "flex", fontSize: 15, color: MUTED, paddingBottom: 6 }}>
          Chance {ladderSubject(ladder)} settles above each strike
        </div>
        {rungs.map((rung) => (
          <div
            key={rung.strike}
            style={{ display: "flex", alignItems: "center", gap: 16, padding: "7px 0" }}
          >
            <div style={{ width: 92, color: MUTED }}>
              {strikeFormat(ladder.kind).strike(rung.strike)}
            </div>
            <div
              style={{
                display: "flex",
                flex: 1,
                height: 10,
                borderRadius: 5,
                background: TRACK,
              }}
            >
              {rung.price !== null ? (
                <div
                  style={{
                    width: `${Math.round(rung.price * 100)}%`,
                    height: 10,
                    borderRadius: 5,
                    background: YES,
                    opacity: rung.price >= 0.5 ? 1 : 0.6,
                  }}
                />
              ) : null}
            </div>
            <div
              style={{
                width: 56,
                display: "flex",
                justifyContent: "flex-end",
                color: rung.outcome === "NO" ? NO : rung.outcome === "YES" ? YES : FG,
              }}
            >
              {rung.price !== null ? formatChance(rung.price) : (rung.outcome ?? "—")}
            </div>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", marginTop: 14, fontSize: 15, color: MUTED }}>
        Settles {formatUtc(ladder.settleTime)} from on-chain pool prices
      </div>
    </div>,
    {
      width: SIZE,
      height: SIZE,
      headers: {
        "Access-Control-Allow-Origin": "*",
        // Odds move; let clients refresh the picture often.
        "Cache-Control": "public, max-age=60",
      },
    },
  );
}
