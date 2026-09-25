#!/usr/bin/env node
/**
 * Classify ALL unprocessed raw notes (grade × subject) against the KICD
 * objectives, using the programmatic classifySubject() entry point. This avoids
 * the shell-quoting fragility of passing multi-word args like "Grade 7".
 *
 * It discovers the distinct (grade, subject) pairs among unprocessed raw_notes
 * and classifies each in turn. Pass --limit to cap chunks per subject, and
 * --grade/--subject to restrict to a single pair:
 *
 *   node scripts/rag/classify-all.mjs                 # everything unprocessed
 *   node scripts/rag/classify-all.mjs --subject Mathematics
 *   node scripts/rag/classify-all.mjs --grade "Grade 7" --subject "Integrated Science" --limit 2
 *
 * Needs OPENROUTER_API_KEY in scripts/.env.
 */

import { getRows, supa, enc } from "../lib/rag.mjs";
import { classifySubject } from "./classify-notes.mjs";

async function main() {
  const args = {};
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const next = process.argv[i + 1];
      args[k] = next !== undefined && !next.startsWith("--") ? next : true;
      if (typeof args[k] === "string") i++;
    }
  }
  const gradeFilter = args.grade?.toString() ?? null;
  const subjectFilter = args.subject?.toString() ?? null;
  const limit = args.limit ? Number(args.limit) : null;

  // Distinct unprocessed (grade, subject) pairs.
  const rows = await getRows(
    "raw_notes",
    "is_processed=eq.false&select=grade,subject&limit=1000",
  );
  const seen = new Set();
  const pairs = [];
  for (const r of rows) {
    const key = `${r.grade}|${r.subject}`;
    if (seen.has(key)) continue;
    if (gradeFilter && r.grade !== gradeFilter) continue;
    if (subjectFilter && r.subject !== subjectFilter) continue;
    seen.add(key);
    pairs.push({ grade: r.grade, subject: r.subject });
  }

  if (!pairs.length) {
    console.log("No unprocessed raw notes to classify.");
    return;
  }
  console.log(`Classifying ${pairs.length} subject(s):`);
  pairs.forEach((p) => console.log(`  - ${p.grade} · ${p.subject}`));

  const summary = [];
  for (const p of pairs) {
    console.log(`\n===== ${p.grade} · ${p.subject} =====`);
    try {
      const res = await classifySubject(p.grade, p.subject, { limit });
      summary.push(res);
    } catch (e) {
      console.error(`  FAILED ${p.grade} · ${p.subject}: ${e.message}`);
    }
  }

  let totalNotes = 0, totalInserted = 0, totalDropped = 0;
  for (const s of summary) {
    totalNotes += s.notes; totalInserted += s.inserted; totalDropped += s.dropped;
  }
  console.log("\n===== TOTAL =====");
  console.log(`notes: ${totalNotes}, inserted: ${totalInserted}, dropped: ${totalDropped}`);
  console.log("Next: node scripts/rag/embed-chunks-all.mjs");
}

main().catch((err) => { console.error(err); process.exit(1); });