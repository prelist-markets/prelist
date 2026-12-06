import { ImageResponse } from "next/og";
import { SHARE, SHARE_SIZE, ShareLogo } from "@/server/share-card";

export const size = SHARE_SIZE;
export const contentType = "image/png";
export const alt = "Prelist: price any token before it lists";

/** The site's link preview: the mark, the line, and a ladder drawn as rungs. */
export default function Image() {
  const rungs = [0.92, 0.74, 0.55, 0.31, 0.12];
  return new ImageResponse(
    <div
      style={{
        ...SHARE_SIZE,
        display: "flex",
        background: SHARE.bg,
        color: SHARE.fg,
        padding: 72,
        gap: 64,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", width: 560 }}>
        <ShareLogo scale={1.2} />
        <div style={{ marginTop: "auto", fontSize: 76, lineHeight: 1.02, letterSpacing: -3 }}>
          Price any token before it lists.
        </div>
        <div style={{ marginTop: 24, fontSize: 26, color: SHARE.muted }}>
          Ladders of yes/no markets on Solana, settled from on-chain data.
        </div>
      </div>
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 26,
        }}
      >
        {[...rungs].reverse().map((p) => (
          <div
            key={p}
            style={{ display: "flex", height: 18, borderRadius: 9, background: SHARE.track }}
          >
            <div
              style={{
                width: `${p * 100}%`,
                height: 18,
                borderRadius: 9,
                background: SHARE.yes,
                opacity: p >= 0.5 ? 1 : 0.6,
              }}
            />
          </div>
        ))}
      </div>
    </div>,
    size,
  );
}
