import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { RULES } from "@prelist/core";

/** The repo's rules document, the contract the code in packages/core implements. */
const RULES_FILE = path.join(process.cwd(), "../../docs/market-rules.md");

export interface RulesDocument {
  /** Markdown after the title and lead paragraph. */
  body: string;
  lead: string;
  sections: { id: string; title: string }[];
  version: number;
}

/** "4.3 Guards and fallbacks" → "4-3-guards-and-fallbacks", stable for links into the rules. */
export function sectionId(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export async function getRulesDocument(): Promise<RulesDocument> {
  "use cache";
  const text = await readFile(RULES_FILE, "utf8");
  // The page supplies its own title; the document's first paragraph becomes the lead.
  const [, afterTitle = ""] = text.split(/^# .*$/m);
  const trimmed = afterTitle.trimStart();
  const leadEnd = trimmed.indexOf("\n\n");
  const lead = leadEnd === -1 ? trimmed : trimmed.slice(0, leadEnd);
  const body = leadEnd === -1 ? "" : trimmed.slice(leadEnd + 2);
  const sections = [...body.matchAll(/^## (.+)$/gm)].map((match) => {
    const title = (match[1] ?? "").trim();
    return { id: sectionId(title), title };
  });
  return { body, lead, sections, version: RULES.version };
}
