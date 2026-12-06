import { RULES } from "@prelist/core";
import type { Metadata } from "next";
import Link from "next/link";
import { Children, type ComponentProps, isValidElement, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { PageShell } from "@/components/layout/page-shell";
import { cn } from "@/lib/utils";
import { getRulesDocument, sectionId } from "@/server/rules";

const SOURCE_URL = "https://github.com/prelist-markets/prelist/blob/main/docs/market-rules.md";
const HISTORY_URL = "https://github.com/prelist-markets/prelist/commits/main/docs/market-rules.md";

export const metadata: Metadata = {
  title: "Market rules",
  description:
    "How Prelist ladders are built, priced and settled: the contract every ladder opens under.",
};

/** Plain text of rendered markdown children, for heading ids. */
function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

function Heading({ level, children }: { level: 2 | 3; children: ReactNode }) {
  const id = sectionId(textOf(Children.toArray(children)));
  const Tag = level === 2 ? "h2" : "h3";
  return (
    <Tag
      id={id}
      className={cn(
        "group scroll-mt-24 font-semibold tracking-[-0.015em]",
        level === 2
          ? "mt-14 mb-4 border-line border-t pt-8 text-[22px] leading-tight first:mt-0 first:border-t-0 first:pt-0"
          : "mt-8 mb-3 text-[17px]",
      )}
    >
      {children}
      <a
        href={`#${id}`}
        aria-label="Link to this section"
        className="ml-2 text-muted-foreground no-underline opacity-0 transition-opacity duration-150 ease-out focus-visible:opacity-100 group-hover:opacity-100"
      >
        #
      </a>
    </Tag>
  );
}

const components: Components = {
  h2: ({ children }) => <Heading level={2}>{children}</Heading>,
  h3: ({ children }) => <Heading level={3}>{children}</Heading>,
  p: ({ children }) => <p className="my-3 leading-relaxed">{children}</p>,
  ul: ({ children }) => <ul className="my-3 flex list-disc flex-col gap-2 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-3 flex list-decimal flex-col gap-2 pl-5">{children}</ol>,
  li: ({ children }) => (
    <li className="pl-1 leading-relaxed marker:text-muted-foreground">{children}</li>
  ),
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  a: ({ href, children }) => (
    <a href={href} className="text-yes">
      {children}
    </a>
  ),
  code: ({ className, children }: ComponentProps<"code">) =>
    className ? (
      // Fenced blocks carry a language class; the <pre> below supplies the frame.
      <code className={cn("num text-[13px]", className)}>{children}</code>
    ) : (
      <code className="num rounded-sm bg-raised px-1.5 py-0.5 text-[0.88em] text-foreground">
        {children}
      </code>
    ),
  pre: ({ children }) => (
    <pre className="my-4 overflow-x-auto rounded-lg border border-line bg-panel p-4 leading-relaxed">
      {children}
    </pre>
  ),
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-lg border border-line">
      <table className="w-full border-collapse text-left text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="bg-panel text-muted-foreground text-xs">{children}</thead>
  ),
  th: ({ children }) => (
    <th className="border-line border-b px-4 py-2.5 font-medium">{children}</th>
  ),
  td: ({ children }) => (
    <td className="border-line border-b px-4 py-2.5 align-top leading-relaxed [tr:last-child_&]:border-b-0">
      {children}
    </td>
  ),
};

const S = RULES.settlement;
/** The numbers people look for first, read from the same constants the engine uses. */
const GLANCE: { label: string; value: string }[] = [
  { label: "Price ladder TWAP", value: `${RULES.priceLadder.twapWindowSeconds / 60} min` },
  { label: "Launch ladder TWAP", value: `${RULES.launchLadder.twapWindowSeconds / 60} min` },
  { label: "Min. coverage", value: `≥ ${S.minCoverage * 100}%` },
  { label: "Max gap to Pyth", value: `${S.crossCheckMaxDiff * 100}%` },
  { label: "Winning share pays", value: "$1" },
];

export default async function RulesPage() {
  const rules = await getRulesDocument();
  return (
    <PageShell>
      <section className="flex max-w-[720px] flex-col gap-3">
        <h1 className="m-0 font-semibold text-[28px] leading-tight tracking-[-0.025em] sm:text-[34px]">
          Market rules
        </h1>
        <p className="m-0 text-muted-foreground leading-relaxed">
          <Markdown components={{ p: ({ children }) => <>{children}</>, code: components.code }}>
            {rules.lead}
          </Markdown>
        </p>
        <p className="m-0 text-muted-foreground text-sm">
          Current version <span className="num text-foreground">{rules.version}</span>. Each ladder
          page and{" "}
          <Link href="/evidence" className="text-yes">
            evidence record
          </Link>{" "}
          names the version it opened under.{" "}
          <a href={SOURCE_URL} className="text-yes">
            Source
          </a>
          {" · "}
          <a href={HISTORY_URL} className="text-yes">
            History
          </a>
        </p>
      </section>

      <dl
        aria-label="Rules at a glance"
        className="m-0 grid grid-cols-2 overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-5"
        style={{ gap: 1 }}
      >
        {GLANCE.map((item) => (
          <div
            key={item.label}
            className="flex flex-col gap-1 bg-panel px-4 py-3.5 last:col-span-2 sm:last:col-span-1"
          >
            <dt className="text-muted-foreground text-xs">{item.label}</dt>
            <dd className="num m-0 text-[17px]">{item.value}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-col gap-10 lg:flex-row lg:items-start lg:gap-14">
        <nav aria-label="Sections" className="lg:sticky lg:top-6 lg:w-[220px] lg:shrink-0">
          <p className="m-0 mb-2 text-muted-foreground text-xs">Sections</p>
          <ol className="m-0 grid list-none grid-cols-1 gap-0.5 p-0 text-sm sm:grid-cols-2 lg:grid-cols-1">
            {rules.sections.map((section) => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  className="block rounded-md px-2.5 py-1.5 text-muted-foreground no-underline transition-[background-color,color] duration-150 ease-out hover:bg-raised hover:text-foreground"
                >
                  {section.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <article className="min-w-0 max-w-[760px] flex-1 text-[15px] text-foreground/90">
          <Markdown remarkPlugins={[remarkGfm]} components={components}>
            {rules.body}
          </Markdown>
        </article>
      </div>
    </PageShell>
  );
}
