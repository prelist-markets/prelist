"use client";

import { Field } from "@base-ui/react/field";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import { AmountField } from "@/components/ui/amount-field";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Segmented } from "@/components/ui/segmented";
import { ApiFailure, postJson } from "@/lib/api";
import { cn } from "@/lib/utils";

/** Wrapped SOL and its Pyth SOL/USD feed, the keeper's default daily asset. */
const SOL = {
  symbol: "SOL",
  mint: "So11111111111111111111111111111111111111112",
  pythFeedId: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
};
const TOKEN_KEY = "prelist-admin-token";
/** Market rules 5: a ladder needs at least 10 minutes before its close, plus time to build. */
const MIN_MINUTES = 15;
const MAX_MINUTES = 7 * 24 * 60;

type AssetChoice = "sol" | "custom";
type CloseChoice = "daily" | "minutes";

function TextField({
  label,
  hint,
  value,
  onValueChange,
  type = "text",
  placeholder,
  className,
}: {
  label: string;
  hint?: ReactNode;
  value: string;
  onValueChange: (value: string) => void;
  type?: "text" | "password";
  placeholder?: string;
  className?: string;
}) {
  return (
    <Field.Root className={cn("flex min-w-0 flex-col gap-2", className)}>
      <div className="flex items-baseline justify-between gap-3 text-muted-foreground text-xs">
        <Field.Label>{label}</Field.Label>
        {hint ? <span>{hint}</span> : null}
      </div>
      <Field.Control
        type={type}
        value={value}
        onValueChange={onValueChange}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        className="num h-11 min-w-0 rounded-lg border border-line-strong bg-raised px-3.5 text-foreground text-sm outline-none transition-[border-color] duration-150 ease-out placeholder:text-muted-foreground focus:border-sel-line"
      />
    </Field.Root>
  );
}

/** The close as unix ms on a whole minute, at least `minutes` from now. */
function closeIn(minutes: number): number {
  return Math.ceil((Date.now() + minutes * 60_000) / 60_000) * 60_000;
}

export function CreateLadderForm() {
  const [asset, setAsset] = useState<AssetChoice>("sol");
  const [symbol, setSymbol] = useState("");
  const [mint, setMint] = useState("");
  const [feed, setFeed] = useState("");
  const [close, setClose] = useState<CloseChoice>("minutes");
  const [minutes, setMinutes] = useState("30");
  const [budget, setBudget] = useState("120");
  const [token, setToken] = useState("");

  // Remembered for this tab only, so a shared machine forgets it.
  useEffect(() => {
    try {
      setToken(sessionStorage.getItem(TOKEN_KEY) ?? "");
    } catch {}
  }, []);

  const minutesValue = Number(minutes);
  const minutesValid =
    Number.isInteger(minutesValue) && minutesValue >= MIN_MINUTES && minutesValue <= MAX_MINUTES;
  const budgetValue = Number(budget);
  const budgetValid = budget.trim() !== "" && budgetValue > 0 && budgetValue <= 10_000;
  const custom = asset === "custom";
  const ready =
    token.length >= 24 &&
    budgetValid &&
    (close === "daily" || minutesValid) &&
    (!custom || (symbol.trim() !== "" && mint.trim() !== ""));

  const create = useMutation({
    mutationFn: async () => {
      const chosen = custom
        ? { symbol: symbol.trim(), mint: mint.trim(), pythFeedId: feed.trim() || null }
        : SOL;
      const { ladderId } = await postJson<{ ladderId: string }>(
        "/api/admin/ladders",
        {
          ...chosen,
          settleTime: close === "daily" ? null : closeIn(minutesValue),
          budgetUsdc: budgetValue,
        },
        { authorization: `Bearer ${token}` },
      );
      try {
        sessionStorage.setItem(TOKEN_KEY, token);
      } catch {}
      return ladderId;
    },
  });

  const error = create.error instanceof ApiFailure ? create.error.message : null;

  return (
    <Panel aria-label="Create a ladder">
      <PanelHeader>
        <h2 className="m-0 font-semibold text-base">Create a ladder</h2>
        <span className="text-muted-foreground text-xs">
          The keeper prices the rungs from recent volatility and seeds them with test USDC
        </span>
      </PanelHeader>
      <form
        className="flex flex-col gap-5 p-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready && !create.isPending) create.mutate();
        }}
      >
        <div className="flex flex-col gap-2">
          <p className="m-0 text-muted-foreground text-xs">Asset</p>
          <Segmented
            label="Asset"
            value={asset}
            onValueChange={setAsset}
            options={[
              { value: "sol", label: "SOL" },
              { value: "custom", label: "Another token" },
            ]}
            className="w-fit"
          />
        </div>

        {custom ? (
          <div className="grid gap-4 sm:grid-cols-[140px_minmax(0,1fr)]">
            <TextField label="Symbol" value={symbol} onValueChange={setSymbol} placeholder="JUP" />
            <TextField
              label="Mint address"
              value={mint}
              onValueChange={setMint}
              placeholder="Solana mainnet mint"
            />
            <TextField
              label="Pyth feed id"
              hint="Optional; without it settlement has no cross-check"
              value={feed}
              onValueChange={setFeed}
              placeholder="64 hex characters"
              className="sm:col-span-2"
            />
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <p className="m-0 text-muted-foreground text-xs">Close</p>
            <Segmented
              label="Close"
              value={close}
              onValueChange={setClose}
              options={[
                { value: "minutes", label: "In minutes" },
                { value: "daily", label: "Next 16:00 UTC" },
              ]}
              className="w-fit"
            />
          </div>
          {close === "minutes" ? (
            <AmountField
              label="Minutes from now"
              unit="min"
              value={minutes}
              onValueChange={(next) => setMinutes(next.replace(/\D/g, ""))}
              error={
                minutes !== "" && !minutesValid
                  ? `Between ${MIN_MINUTES} minutes and 7 days.`
                  : undefined
              }
            />
          ) : null}
        </div>

        <AmountField
          label="Seed liquidity"
          hint="Split across the rungs"
          value={budget}
          onValueChange={setBudget}
          error={budget !== "" && !budgetValid ? "Up to 10,000 test USDC." : undefined}
          className="sm:max-w-[calc(50%-8px)]"
        />

        <TextField
          label="Admin token"
          hint="Checked by the keeper, never stored on this site"
          type="password"
          value={token}
          onValueChange={setToken}
        />

        {error ? <Notice title="Not created">{error}</Notice> : null}
        {create.data ? (
          <p className="m-0 rounded-lg bg-yes-tint p-3.5 text-sm">
            Ladder created.{" "}
            <Link href={`/l/${create.data}`} className="text-yes">
              Open it
            </Link>
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" variant="yes" size="lg" disabled={!ready || create.isPending}>
            {create.isPending ? "Building rungs on devnet…" : "Create ladder"}
          </Button>
          <span className="text-muted-foreground text-xs">
            Each rung is its own market; building six takes about a minute and 0.2 devnet SOL.
          </span>
        </div>
      </form>
    </Panel>
  );
}
