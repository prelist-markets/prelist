// Bundles the keeper and its workspace packages into one ESM file, so production
// runs plain node (no tsx, no node_modules) and uses less memory.
import { build } from "esbuild";

await build({
  entryPoints: ["src/main.ts"],
  outfile: "dist/main.mjs",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  logLevel: "warning",
  // CommonJS dependencies inside an ESM bundle still expect these globals.
  banner: {
    js: [
      'import { createRequire } from "node:module";',
      'import { fileURLToPath as __toPath } from "node:url";',
      'import { dirname as __dirnameOf } from "node:path";',
      "const require = createRequire(import.meta.url);",
      "const __filename = __toPath(import.meta.url);",
      "const __dirname = __dirnameOf(__filename);",
    ].join("\n"),
  },
});
