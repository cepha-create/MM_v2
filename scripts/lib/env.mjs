// Shared .env loader for all scripts under scripts/.
//
// `loadRootEnv(import.meta.url)` finds the nearest `.env` by walking up
// directories from the CALLER'S file — so scripts keep working no matter how
// deep they are nested (e.g. scripts/auth/foo.mjs still loads scripts/.env).
//
// `loadEnvFile(fileUrl)` loads a specific .env file (e.g. frontend/.env) into
// process.env without overwriting vars already set in the shell.
//
// Values may be wrapped in single/double quotes, which are stripped. A `#`
// starts a comment.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

function parseIntoEnv(path) {
  let raw;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return;
  }
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const key = t.slice(0, eq).trim();
    let value = t.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function findEnvUp(fromFileUrl) {
  let d = dirname(fileURLToPath(fromFileUrl));
  for (;;) {
    const candidate = resolve(d, ".env");
    try {
      if (readFileSync(candidate, "utf8")) return candidate;
    } catch {
      /* not here */
    }
    const parent = dirname(d);
    if (parent === d) return null;
    d = parent;
  }
}

/** Load scripts/.env by walking up from the caller's file. */
export function loadRootEnv(fromFileUrl) {
  const p = findEnvUp(fromFileUrl);
  if (p) parseIntoEnv(p);
}

/** Load an explicit .env file (accepts a file: URL or a path). */
export function loadEnvFile(fileUrl) {
  let p;
  try {
    p = fileURLToPath(fileUrl);
  } catch {
    p = resolve(fileUrl);
  }
  parseIntoEnv(p);
}