"use client";

import { useState } from "react";
import { AmountField } from "@/components/ui/amount-field";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";

const STATUS = [
  { value: "live", label: "Live" },
  { value: "settling", label: "Settling" },
  { value: "settled", label: "Settled" },
] as const;

export function ControlsDemo() {
  const [status, setStatus] = useState<(typeof STATUS)[number]["value"]>("live");
  const [amount, setAmount] = useState("25.00");
  const tooMuch = Number(amount) > 412.08;

  return (
    <div className="flex flex-col gap-5">
      <Segmented label="Status" options={STATUS} value={status} onValueChange={setStatus} />
      <AmountField
        label="You pay"
        hint={<span className="num">Balance 412.08</span>}
        value={amount}
        onValueChange={setAmount}
        error={tooMuch ? "That is more than your balance of 412.08 USDC." : undefined}
        className="max-w-sm"
      />
      <div className="flex flex-wrap gap-2">
        <Button variant="yes" size="lg">
          Buy YES
        </Button>
        <Button variant="no" size="lg">
          Buy NO
        </Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="outline">Trade</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="link">Full rules</Button>
        <Button variant="yes" size="lg" disabled>
          Disabled
        </Button>
      </div>
    </div>
  );
}
