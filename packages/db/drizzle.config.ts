import { defineConfig } from "drizzle-kit";

try {
  process.loadEnvFile("../../.env.local");
} catch {
  // No local env file: DATABASE_URL comes from the environment (CI, hosting).
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./migrations",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
  strict: true,
  verbose: true,
});
