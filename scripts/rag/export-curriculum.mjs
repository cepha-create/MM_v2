#!/usr/bin/env node
/**
 * Export the 10 core subjects' curriculum maps to JSON files under
 * `scripts/rag/data/maps/<grade>/<subject>.json`, from the cbcteacher curricula
 * source (which is a structured extraction of the official KICD designs).
 *
 * Each file is an array of rows in the exact shape `load-curriculum.mjs`
 * consumes: `{ strand, sub_strand, objective, ordering, source_url }`.
 *
 * Usage:
 *   node scripts/rag/export-curriculum.mjs                 # all grades × all core subjects
 *   node scripts/rag/export-curriculum.mjs --subject English     # one subject, all grades
 *   node scripts/rag/export-curriculum.mjs --grade "Grade 7"     # one grade, all subjects
 *   node scripts/rag/export-curriculum.mjs --subject Integrated Science --grade "Grade 7"
 *   node scripts/rag/export-curriculum.mjs --force                # re-download source
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "../lib/rag.mjs";
import { loadCurriculaData, recordToRows } from "./curricula-source.mjs";
import { CORE_SUBJECTS, GRADE_KEY_ORDER, sourceNameFor, displayLabel } from "./core-subjects.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_ROOT = `${__dirname}/data/maps`;
const KICD_GRADE_PAGE = (grade) =>
  `https://kicd.ac.ke/cbc-materials/curriculum-designs/${grade
    .toLowerCase()
    .replace(/ /g, "-")}-designs/`;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const data = await loadCurriculaData({ force: args.force === true });

  const byKey = new Map();
  for (const r of data.curricula ?? []) byKey.set(`${r.grade}|${r.subject}`, r);

  let writeCount = 0, skipCount = 0;
  const skipped = [];

  for (const slug of Object.keys(CORE_SUBJECTS)) {
    const targetLabel = args.subject ? args.subject.toLowerCase() : null;
    if (targetLabel && !CORE_SUBJECTS[slug].label.toLowerCase().includes(targetLabel)
      && !(CORE_SUBJECTS[slug].title ?? "").toLowerCase().includes(targetLabel)
      && !displayLabel(slug).toLowerCase().includes(targetLabel)) {
      continue;
    }

    for (const grade of GRADE_KEY_ORDER) {
      if (args.grade && args.grade !== grade) continue;
      const sourceName = sourceNameFor(slug, grade);
      if (!sourceName) {
        skipped.push(`${grade} · ${displayLabel(slug)} (no alias)`);
        skipCount++;
        continue;
      }
      const record = byKey.get(`${grade}|${sourceName}`);
      if (!record) {
        skipped.push(`${grade} · ${sourceName} (not in source)`);
        skipCount++;
        continue;
      }
      const rows = recordToRows(record, KICD_GRADE_PAGE(grade));
      const outFile = `${OUT_ROOT}/${grade}/${sourceName}.json`;
      mkdirSync(dirname(outFile), { recursive: true });
      writeFileSync(outFile, JSON.stringify(rows, null, 2));
      writeCount++;
      console.log(`✅ ${grade} · ${sourceName} (${rows.length} objectives)`);
    }
  }

  console.log(`\nWrote ${writeCount} map file(s); skipped ${skipCount}:`);
  skipped.forEach((s) => console.log(`   - ${s}`));
  console.log(`Output: ${OUT_ROOT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});