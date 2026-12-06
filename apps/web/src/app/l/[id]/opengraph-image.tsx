import { ImageResponse } from "next/og";
import { getLadderView, getLiveState } from "@/server/ladders";
import { LadderShareCard, SHARE, SHARE_SIZE, ShareLogo } from "@/server/share-card";

export const size = SHARE_SIZE;
export const contentType = "image/png";
export const alt = "A Prelist ladder: yes/no markets at each strike, with live odds";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ladder = await getLadderView(id).catch(() => null);
  if (!ladder) {
    return new ImageResponse(
      <div
        style={{
          ...SHARE_SIZE,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: SHARE.bg,
        }}
      >
        <ShareLogo scale={2} />
      </div>,
      size,
    );
  }
  const live = await getLiveState(ladder).catch(() => null);
  return new ImageResponse(<LadderShareCard ladder={ladder} live={live} />, size);
}
