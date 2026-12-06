"use client";

import { createContext, type ReactNode, useContext } from "react";
import { type StrikeFormat, strikeFormat } from "@/lib/ladder";

const StrikeFormatContext = createContext<StrikeFormat>(strikeFormat("price"));

/** Price ladders show prices; launch ladders show FDVs. Everything under a ladder reads this. */
export function StrikeFormatProvider({
  kind,
  children,
}: {
  kind: "price" | "launch";
  children: ReactNode;
}) {
  return <StrikeFormatContext value={strikeFormat(kind)}>{children}</StrikeFormatContext>;
}

export function useStrikeFormat(): StrikeFormat {
  return useContext(StrikeFormatContext);
}
