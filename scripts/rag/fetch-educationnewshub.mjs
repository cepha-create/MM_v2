#!/usr/bin/env node
/**
 * Download + ingest CBC notes from educationnewshub.co.ke.
 *
 * Fetches the Grade 7 free CBE notes page, finds each subject's note PDF/DOCX
 * (direct wp-content upload links), downloads it, extracts clean text, and
 * inserts it into `raw_notes` (with the source registered in `note_sources`).
 *
 * Only ingests subjects that exist in our core-subjects config. Use `--subject`
 * to limit to one. Idempotent: skips a (source_url, title) pair already ingested.
 *
 * Usage:
 *   node scripts/rag/fetch-educationnewshub.mjs
 *   node scripts/rag/fetch-educationnewshub.mjs --subject "Integrated Science"
 *
 * Needs SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in scripts/.env.
 */

import { parseArgs, supa, getRows, pdfToText, docxToText, sleep, enc } from "../lib/rag.mjs";
import { displayLabel } from "./core-subjects.mjs";

const PAGE =
  "https://educationnewshub.co.ke/grade-7-free-cbe-notes-latest/";
const SOURCE_NAME = "educationnewshub";
const GRADE = "Grade 7";

// Map source note links -> canonical core-subject slug. Each entry lists
// substrings to match against the link's label OR url (lowercased).
const SOURCE_RULES = [
  { slug: "integratedScience", keys: ["integrated science"] },
  { slug: "mathematics", keys: ["mathematics", "maths"] },
  { slug: "english", keys: ["english"] },
  { slug: "kiswahili", keys: ["kiswahili"] },
  { slug: "socialStudies", keys: ["social studies", "g7 social"] },
  { slug: "preTechnical", keys: ["pretechnical", "pre-technical", "pre technical", "pre tech"] },
  { slug: "creativeArts", keys: ["creative arts", "creative arts & sports", "creative arts and sports"] },
  { slug: "religiousEducationCRE", keys: ["cre notes", "christian religious"] },
];

function slugFor(label, url) {
  const blob = `${label} ${url}`.toLowerCase();
  for (const rule of SOURCE_RULES) {
    if (rule.keys.some((k) => blob.includes(k))) return rule.slug;
  }
  return null;
}

async function findNotes() {
  const res = await fetch(PAGE, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`GET ${PAGE} -> ${res.status}`);
  const html = await res.text();
  // match wp-content upload links + their visible label text
  const anchors = [...html.matchAll(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)]
    .map((m) => ({ href: m[1], label: (m[2] || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() }))
    .filter((a) => /wp-content\/uploads/.test(a.href) && /\.(pdf|docx?)$/i.test(a.href));

  const found = [];
  for (const a of anchors) {
    if (!/\.(pdf|docx?)$/i.test(a.href)) continue;
    const slug = slugFor(a.label, a.href);
    if (slug) found.push({ slug, title: a.label || displayLabel(slug), url: a.href });
  }
  // dedupe by url
  const seen = new Set();
  return found.filter((f) => !seen.has(f.url) && seen.add(f.url));
}

async function ensureSource() {
  let sources = await getRows("note_sources", `name=eq.${enc(SOURCE_NAME)}`);
  if (sources?.length) return sources[0].id;
  const created = await supa("/rest/v1/note_sources", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ name: SOURCE_NAME, base_url: "https://educationnewshub.co.ke", license: "permissioned" }),
  });
  return created?.[0]?.id ?? null;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const want = args.subject ? args.subject.toLowerCase() : null;

  const notes = await findNotes();
  console.log(`Found ${notes.length} note download(s) on the page.`);
  if (!notes.length) { console.log("Nothing to do."); return; }

  const sourceId = await ensureSource();
  let ingested = 0, skipped = 0, failed = 0;

  for (const n of notes) {
    const subject = displayLabel(n.slug);
    if (want && !subject.toLowerCase().includes(want) && !displayLabel(n.slug).toLowerCase().includes(want)) {
      continue;
    }

    // Idempotency: skip if this source_url already ingested.
    const existing = await getRows("raw_notes", `source_url=eq.${enc(n.url)}`);
    if (existing?.length) { console.log(`  ⇢ skip ${subject} (already ingested)`); skipped++; continue; }

    try {
      const res = await fetch(n.url, { headers: { "User-Agent": "Mozilla/5.0" } });
      if (!res.ok) throw new Error(`GET ${n.url} -> ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const text = /\.pdf$/i.test(n.url) ? await pdfToText(buf) : (await docxToText(buf));
      if (!text || text.trim().length < 400) throw new Error("too little text (image PDF/empty docx)");

      await supa("/rest/v1/raw_notes", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          source_id: sourceId, grade: GRADE, subject,
          source_url: n.url, title: n.title, body: text, is_processed: false,
        }),
      });
      ingested++;
      console.log(`  ✅ ${subject} (${text.length} chars -> raw_notes)`);
      await sleep(400);
    } catch (e) {
      failed++;
      console.log(`  ❌ ${subject}: ${e.message}`);
    }
  }

  console.log(`\nIngested ${ingested}; skipped ${skipped}; failed ${failed}.`);
  console.log("Next: node scripts/rag/classify-notes.mjs --grade \"Grade 7\" --subject ...");
}

main().catch((err) => { console.error(err); process.exit(1); });