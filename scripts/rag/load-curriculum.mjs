#!/usr/bin/env node
/**
 * Load the official KICD curriculum map (strands → sub-strands → specific
 * learning outcomes) for one (grade, subject) into `curriculum_strands`.
 *
 * This is the authoritative reference the classifier matches notes against and
 * the metadata retrieval filters on, so it should come from the REAL KICD design
 * PDF — not hand-typed guesses.
 *
 * Two input modes:
 *   A) JSON   --grade "Grade 7" --subject "Integrated Science" --file map.json
 *      map.json = array of { strand, sub_strand?, objective, indicators?, ordering?, source_url? }
 *      This is the recommended, deterministic path. Produce it by extracting the
 *      KICD PDF text (see scripts/rag/README) and structuring it.
 *
 *   B) Text (experimental) --file design.txt --source-url "..."
 *      Best-effort parser for a raw paste of a KICD design. Uses the heading
 *      pattern "Strand N" / "Sub-strand N.M" and the "should be able to" cue.
 *
 * Writes are upserts keyed on (grade, subject, strand, sub_strand, objective),
 * so re-running is idempotent.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, supa } from "../lib/rag.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const grade = args.grade;
  const subject = args.subject;
  const file = args.file;
  const sourceUrl = args.sourceUrl ?? args["source-url"] ?? null;

  // Bulk mode: load every exported map under data/maps/ (grade derives from the
  // folder name, subject from the filename). Optionally narrow by --grade / --subject.
  if (!file) {
    const mapsRoot = join(__dirname, "data", "maps");
    const targets = collectMapFiles(mapsRoot, grade, subject);
    if (!targets.length) {
      console.error("No map files found. Run export-curriculum.mjs first (or pass --file).");
      process.exit(1);
    }
    let ok = 0, totalRows = 0;
    for (const t of targets) {
      const n = await loadOne({ grade: t.grade, subject: t.subject, file: t.file });
      totalRows += n;
      if (n >= 0) ok++;
    }
    console.log(`\nLoaded ${ok}/${targets.length} map(s), ${totalRows} objectives total.`);
    return;
  }

  if (!grade || !subject) {
    console.error("Single-file mode needs --grade and --subject too.");
    process.exit(1);
  }
  await loadOne({ grade, subject, file, sourceUrl });
}

/** Find all *.json maps under root, grouped by grade folder, filtered by args. */
function collectMapFiles(root, gradeFilter, subjectFilter) {
  const out = [];
  if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) return out;
  for (const gradeDir of readdirSync(root)) {
    if (gradeFilter && gradeDir !== gradeFilter) continue;
    const gPath = join(root, gradeDir);
    if (!statSync(gPath).isDirectory()) continue;
    for (const f of readdirSync(gPath)) {
      if (!f.endsWith(".json")) continue;
      const subjectName = f.slice(0, -5);
      if (subjectFilter && subjectName !== subjectFilter) continue;
      out.push({ grade: gradeDir, subject: subjectName, file: join(gPath, f) });
    }
  }
  return out.sort((a, b) => (a.grade < b.grade ? -1 : a.grade > b.grade ? 1 : 0));
}

/** Read, normalise and upsert a single map file. Returns rows written. */
async function loadOne({ grade, subject, file, sourceUrl }) {
  const raw = readFileSync(file, "utf8").trim();
  let entries;
  if (raw.startsWith("[") || raw.startsWith("{")) {
    entries = JSON.parse(raw);
    if (!Array.isArray(entries)) entries = [entries];
  } else {
    entries = parseKicdText(raw);
  }

  const rows = entries.map((e, i) => {
    if (!e.strand || !e.objective) {
      throw new Error(`Row ${i} in ${relative(process.cwd(), file)} must have "strand" and "objective".`);
    }
    return {
      grade,
      subject,
      strand: e.strand,
      sub_strand: e.sub_strand ?? null,
      objective: e.objective,
      indicators: Array.isArray(e.indicators) ? e.indicators : null,
      ordering: e.ordering ?? i + 1,
      source_url: e.source_url ?? sourceUrl,
    };
  });

  const batchSize = 100;
  let written = 0;
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const result = await supa("/rest/v1/curriculum_strands?on_conflict=grade,subject,strand,sub_strand,objective", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates" },
      body: JSON.stringify(batch),
    });
    written += Array.isArray(result) ? result.length : 0;
  }

  const distinctStrands = new Set(rows.map((r) => r.strand)).size;
  console.log(`  ${grade} · ${subject}: ${written}/${rows.length} written (${distinctStrands} strands)`);
  return rows.length;
}

/**
 * Best-effort parser for a raw KICD design text paste.
 * Recognises:
 *   "Strand 3: Plants and Environment"        (or "STRAND 3.0: ...")
 *   "Sub-strand 3.2: Photosynthesis"           (or "SUB-STRAND 3.2 ...")
 *   objectives as bullet lines after a header that contains "should be able to".
 * Returns [{ strand, sub_strand, objective }].
 */
export function parseKicdText(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l);
  const strandRe = /^(?:strand\s*)?(\d+)(?:\.0)?\s*[:.-]\s*(.+)$/i;
  const subRe = /^(?:sub[\s-]*strand\s*)?(\d+)\.(\d+)\s*[:.-]\s*(.+)$/i;

  const entries = [];
  let strand = null;
  let subStrand = null;
  let collecting = false;

  const flush = () => {
    if (strand && collecting) {
      entries.push({ strand, sub_strand: subStrand, objective: collecting });
      collecting = null;
    }
  };

  for (const line of lines) {
    const s = line.match(strandRe);
    if (s && !line.match(subRe)) {
      flush();
      strand = `Strand ${s[1]}: ${cap(s[2])}`;
      subStrand = null;
      collecting = null;
      continue;
    }
    const ss = line.match(subRe);
    if (ss) {
      flush();
      strand = strand ?? `Strand ${ss[1]}`;
      subStrand = `Sub-strand ${ss[1]}.${ss[2]}: ${cap(ss[3])}`;
      collecting = null;
      continue;
    }
    // Start collecting objective bullets when we hit the outcomes cue.
    if (/learner\s+should be able to|specific\s+learning\s+outcomes?/i.test(line)) {
      flush();
      collecting = [];
      continue;
    }
    if (Array.isArray(collecting)) {
      // Objective bullets: "a) ..." "i) ..." "• ..." or a sentence.
      const bullet = line.replace(/^[a-z\d)\-•–·]+\s*/i, "").replace(/^[•]\s*/, "").trim();
      if (bullet) collecting.push(bullet);
      if (collecting.length > 12) collecting = collecting.join(" "); // safety cap
    }
  }
  flush();

  // Collapse if we captured a bullet array.
  for (const e of entries) {
    if (Array.isArray(e.objective)) e.objective = e.objective.join(" ");
  }
  return entries.filter((e) => typeof e.objective === "string" && e.objective.trim());
}

function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});