#!/usr/bin/env node
// Convenience runner for the admin scripts in this folder.
//
// Usage:
//   node scripts/run.mjs verify        # read-only DB state check
//   node scripts/run.mjs edge          # DB-backed edge cases (creates+cleans test data)
//   node scripts/run.mjs e2e           # full E2E against deployed functions
//   node scripts/run.mjs import FILE   # bulk import an admissions CSV
//   node scripts/run.mjs curriculum ...# load curriculum map (pass-through args)
//   node scripts/run.mjs fetch ...     # ingest raw notes
//   node scripts/run.mjs classify ...  # tag chunks against objectives (DeepSeek)
//   node scripts/run.mjs embed ...     # embed chunks (Gemini)
//   node scripts/run.mjs selftest      # run the rag helper self-test
//
// All scripts read SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY from scripts/.env
// (the LLM steps additionally read OPENROUTER_API_KEY; embeddings run locally).

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const [cmd, ...rest] = process.argv.slice(2);

const targets = {
  verify: "auth/verify-state.mjs",
  edge: "auth/edge-cases.mjs",
  e2e: "auth/e2e-deployed.mjs",
  import: "auth/import-admission-numbers.mjs",
  curriculum: "rag/load-curriculum.mjs",
  load: "rag/load-curriculum.mjs",
  "load-maps": "rag/load-curriculum.mjs",
  "export-maps": "rag/export-curriculum.mjs",
  "fetch-notes": "rag/fetch-notes.mjs",
  "fetch-news": "rag/fetch-educationnewshub.mjs",
  "fetch-educationnewshub": "rag/fetch-educationnewshub.mjs",
  fetch: "rag/fetch-notes.mjs",
  classify: "rag/classify-notes.mjs",
  classifyAll: "rag/classify-all.mjs",
  "classify-all": "rag/classify-all.mjs",
  embed: "rag/embed-chunks.mjs",
  embedAll: "rag/embed-chunks-all.mjs",
  "embed-all": "rag/embed-chunks-all.mjs",
  selftest: "rag/self-test.mjs",
};

if (targets[cmd] === undefined) {
  console.error(
    "Usage: node scripts/run.mjs <verify|edge|e2e|import FILE|curriculum ...|fetch ...|classify ...|embed ...|selftest>",
  );
  process.exit(1);
}

const script = resolve(__dirname, targets[cmd]);

// Admission importer takes the file as a bare positional -> --file arg.
const args = cmd === "import" && rest[0] ? ["--file", rest[0]] : rest;

try {
  execFileSync(process.execPath, [script, ...args], {
    stdio: "inherit",
  });
} catch (e) {
  process.exit(e.status ?? 1);
}