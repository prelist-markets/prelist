import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { CreateLadderForm } from "@/components/admin/create-ladder-form";
import { PageShell } from "@/components/layout/page-shell";
import { Notice, Skeleton } from "@/components/ui/notice";
import { Num } from "@/components/ui/num";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Stat, StatList } from "@/components/ui/stat";
import { type JobStatus, LOW_KEEPER_SOL, LOW_SPONSOR_SOL } from "@/lib/admin";
import { explorerAddress, formatAge, shortAddress } from "@/lib/time";
import { cn } from "@/lib/utils";
import { getAdminOverview } from "@/server/admin";

export const metadata: Metadata = {
  title: "Operator",
  description: "Keeper health and ladder creation.",
  robots: { index: false },
};

const JOBS: { name: string; does: string }[] = [
  { name: "sample", does: "Pyth price each minute" },
  { name: "settle", does: "Settles ladders past their close" },
  { name: "snapshot", does: "Rung prices every 5 minutes" },
  { name: "create", does: "Daily ladders and unfinished rungs" },
];

function Dot({ tone }: { tone: "ok" | "warn" | "bad" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        tone === "ok" ? "bg-yes" : tone === "warn" ? "bg-no" : "bg-danger",
      )}
    />
  );
}

function JobRow({
  name,
  does,
  job,
  now,
}: {
  name: string;
  does: string;
  job?: JobStatus;
  now: number;
}) {
  const last = job?.lastSucceededAt ? Date.parse(job.lastSucceededAt) : null;
  const tone = !job ? "bad" : job.lastError ? "bad" : last === null ? "warn" : "ok";
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-line border-b px-5 py-3 text-sm last:border-b-0 sm:grid-cols-[120px_minmax(0,1fr)_auto]">
      <span className="flex items-center gap-2.5 font-medium">
        <Dot tone={tone} />
        <span className="num">{name}</span>
      </span>
      <span className="order-3 col-span-2 text-muted-foreground sm:order-none sm:col-span-1">
        {job?.lastError ? <span className="text-danger">{job.lastError}</span> : does}
      </span>
      <span className="num text-right text-muted-foreground text-xs">
        {job?.running ? "running" : last === null ? "not run yet" : formatAge(now - last)}
      </span>
    </li>
  );
}

function Balance({
  label,
  address,
  sol,
  low,
}: {
  label: string;
  address: string;
  sol: number | null;
  low: number;
}) {
  return (
    <Stat
      label={
        <a
          href={explorerAddress(address)}
          target="_blank"
          rel="noopener"
          className="text-muted-foreground hover:text-foreground"
        >
          {label} {shortAddress(address)}
        </a>
      }
    >
      <span className={cn(sol !== null && sol < low && "text-no")}>
        <Num value={sol}>{sol === null ? "—" : sol.toFixed(2)}</Num>{" "}
        <span className="text-muted-foreground text-sm">SOL</span>
      </span>
    </Stat>
  );
}

async function Health() {
  await connection();
  const overview = await getAdminOverview().catch(() => null);
  if (!overview)
    return <Notice title="Status is unavailable right now">Reload in a moment.</Notice>;
  const { health, keeper, sponsor } = overview;
  const now = health ? Date.parse(health.now) : Date.now();
  const lowFunds =
    (keeper.sol !== null && keeper.sol < LOW_KEEPER_SOL) ||
    (sponsor?.sol != null && sponsor.sol < LOW_SPONSOR_SOL);
  const attention = health ? [...health.ladders.review, ...health.ladders.overdue] : [];

  return (
    <div className="flex flex-col gap-4">
      <Panel>
        <PanelHeader>
          <h2 className="m-0 flex items-center gap-2.5 font-semibold text-base">
            <Dot tone={!health ? "bad" : health.ok ? "ok" : "warn"} />
            Keeper {!health ? "unreachable" : health.ok ? "healthy" : "needs attention"}
          </h2>
          {overview.keeperUrl ? (
            <a
              href={new URL("/health", overview.keeperUrl).toString()}
              target="_blank"
              rel="noopener"
              className="num text-muted-foreground text-xs hover:text-foreground"
            >
              {new URL(overview.keeperUrl).host}
            </a>
          ) : (
            <span className="text-muted-foreground text-xs">KEEPER_URL is not set</span>
          )}
        </PanelHeader>
        <div className="flex flex-col gap-5 p-5">
          <StatList>
            <Stat label="Open">{health?.ladders.open ?? "—"}</Stat>
            <Stat label="Building">{health?.ladders.creating ?? "—"}</Stat>
            <Stat label="Settling">{health?.ladders.settling ?? "—"}</Stat>
            <Stat label="Review">{health?.ladders.review.length ?? "—"}</Stat>
            <Stat label="Database">
              {health ? (health.database === "ok" ? "ok" : "down") : "—"}
            </Stat>
            <Balance
              label="Keeper"
              address={keeper.address}
              sol={keeper.sol}
              low={LOW_KEEPER_SOL}
            />
            {sponsor ? (
              <Balance
                label="Sponsor"
                address={sponsor.address}
                sol={sponsor.sol}
                low={LOW_SPONSOR_SOL}
              />
            ) : null}
          </StatList>
          {lowFunds ? (
            <p className="m-0 text-muted-foreground text-sm">
              Devnet SOL is running low. Top up from{" "}
              <a
                href="https://faucet.solana.com"
                target="_blank"
                rel="noopener"
                className="text-yes"
              >
                faucet.solana.com
              </a>
              ; a ladder costs about 0.2 SOL to build.
            </p>
          ) : null}
          {attention.length > 0 ? (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm">
              {attention.map((id) => (
                <li key={id} className="flex items-center gap-2.5">
                  <Dot tone="warn" />
                  <Link href={`/l/${id}`} className="num text-yes">
                    {id.slice(0, 8)}
                  </Link>
                  <span className="text-muted-foreground">
                    {health?.ladders.review.includes(id)
                      ? "held for review"
                      : "past its close and not settled"}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </Panel>

      <Panel>
        <PanelHeader>
          <h2 className="m-0 font-semibold text-base">Jobs</h2>
          <span className="text-muted-foreground text-xs">Last success</span>
        </PanelHeader>
        <ol className="m-0 list-none p-0">
          {JOBS.map((job) => (
            <JobRow key={job.name} {...job} job={health?.jobs[job.name]} now={now} />
          ))}
        </ol>
      </Panel>
    </div>
  );
}

export default function AdminPage() {
  return (
    <PageShell>
      <section className="flex max-w-[680px] flex-col gap-3">
        <h1 className="m-0 font-semibold text-[28px] leading-tight tracking-[-0.025em] sm:text-[34px]">
          Operator
        </h1>
        <p className="m-0 text-muted-foreground leading-relaxed">
          The keeper creates, prices and settles every ladder on its own. This page shows what it is
          doing and lets an operator open an extra ladder.
        </p>
      </section>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
          <Health />
        </Suspense>
        <CreateLadderForm />
      </div>
    </PageShell>
  );
}
