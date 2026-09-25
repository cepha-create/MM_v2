// Curricula source client: downloads, caches and parses cbcteacher's
// `data/curricula.js` (a structured, KICD-derived strand/sub-strand/objective
// extraction). Exposes helpers to normalise records into the shape that
// `load-curriculum.mjs` expects.
//
// Design intent:
//   * The source data is ~2.4 MB. We cache it locally under data/cache/ so we
//     don't re-download on every run.
//   * We take ONLY strand / sub-strand / objective text (official KICD content),
//     and re-add the standard KICD objective stem so stored objectives read like
//     the authentic documents we're mirroring.
//   * cbcteacher's own derived fields (termMembership, estimatedLessonWeight,
//     allocationMethod) are ignored — they are not part of the KICD design.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const SOURCE_URL = "https://cbcteacher.co.ke/data/curricula.js?v=20260607-2";
const CACHE_FILE = `${__dirname}/data/cache/curricula.json`;
const OBJECTIVE_STEM =
  "By the end of the sub-strand, the learner should be able to ";

/** Download (if needed) and cache the curricula.js payload as JSON. */
export async function loadCurriculaData({ force = false } = {}) {
  if (!force && existsSync(CACHE_FILE)) {
    return JSON.parse(readFileSync(CACHE_FILE, "utf8"));
  }
  const res = await fetch(SOURCE_URL, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`curricula source -> ${res.status}`);
  const js = await res.text();
  const m = js.match(/window\.CURRICULA_DATA\s*=\s*([\s\S]*?);?\s*$/);
  if (!m) throw new Error("Could not parse curricula.js payload");
  const data = JSON.parse(m[1]);
  mkdirSync(dirname(CACHE_FILE), { recursive: true });
  writeFileSync(CACHE_FILE, JSON.stringify(data));
  console.log(`cached curricula source -> ${relative(process.cwd(), CACHE_FILE)}`);
  return data;
}

/** Official stem + objective tail (idempotent — won't double-prefix). */
export function withObjectiveStem(objective) {
  const o = String(objective ?? "").trim();
  if (!o) return "";
  return o.toLowerCase().startsWith("by the end of") ? o : OBJECTIVE_STEM + o;
}

/**
 * Normalise one cbcteacher curriculum record into an array of rows in the exact
 * `load-curriculum.mjs` JSON shape:
 *   [{ strand, sub_strand, objective, ordering, source_url }]
 */
export function recordToRows(record, sourceUrl) {
  const rows = [];
  for (const strand of record.strands ?? []) {
    for (const sub of strand.subStrands ?? []) {
      const subName = typeof sub === "string" ? sub : sub?.name;
      const objectives = typeof sub === "string" ? [] : (sub?.objectives ?? []);
      for (const obj of objectives) {
        if (!obj) continue;
        rows.push({
          strand: strand.strand,
          sub_strand: subName ?? null,
          objective: withObjectiveStem(obj),
          ordering: rows.length + 1,
          source_url: sourceUrl,
        });
      }
    }
  }
  return rows;
}