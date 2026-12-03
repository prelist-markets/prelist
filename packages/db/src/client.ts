import { drizzle } from "drizzle-orm/neon-http";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

/**
 * Any Drizzle Postgres database with our schema: Neon over HTTP in the apps,
 * in-memory PGlite in tests. The HTTP driver has no transactions, so every
 * query here is a single statement that is safe to repeat.
 */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Connects to Neon over HTTP; works from long-running Node and from serverless routes alike. */
export function connect(url = process.env.DATABASE_URL): Db {
  if (!url) throw new Error("set DATABASE_URL");
  return drizzle(url, { schema });
}
