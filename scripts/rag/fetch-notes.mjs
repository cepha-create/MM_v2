#!/usr/bin/env node
/**
 * Ingest raw CBC notes for a (grade, subject) into `raw_notes` (unclassified).
 *
 * Accepts either a local text/markdown file or one or more remote URLs. Remote
 * pages are fetched and stripped to plain text. Registrar rows are added to
 * `note_sources` on first use so every chunk can be attributed.
 *
 * Usage:
 *   # one local file of notes
 *   node scripts/fetch-notes.mjs --grade "Grade 7" --subject "Integrated Science" \
 *       --source cbcteacher --source-url note.md --title "Photosynthesis notes" \
 *       --file note.md
 *
 *   # one remote page
 *   node scripts/fetch-notes.mjs --grade "Grade 7" --subject "Integrated Science" \
 *       --source cbcteacher --url https://... --title "..."
 *
 * Idempotent: skips a (source_url, title) pair if it already exists in raw_notes.
 */

import { readFileSync, existsSync } from "node:fs";
import { parseArgs, supa, getRows, htmlToText, pdfToText, docxToText, sleep, enc } from "../lib/rag.mjs";

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const grade = args.grade;
  const subject = args.subject;
  const source = args.source ?? "unclassified";
  const title = args.title ?? null;
  const file = args.file ?? null;
  const url = args.url ?? null;
  const sourceUrl = args.sourceUrl ?? args["source-url"] ?? (url ?? file);

  if (!grade || !subject || !sourceUrl) {
    console.error("Usage: node scripts/fetch-notes.mjs --grade G --subject S --source NAME [--file PATH | --url URL] [--title T]");
    process.exit(1);
  }

  // ---- resolve/log the source in note_sources (get or create) ----
  let sources = await getRows("note_sources", `name=eq.${enc(source)}`);
  let sourceId = sources?.[0]?.id ?? null;
  if (!sourceId) {
    const created = await supa("/rest/v1/note_sources", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ name: source, base_url: url, license: "unknown" }),
    });
    sourceId = created?.[0]?.id ?? null;
    if (!sourceId) throw new Error("Could not create note_sources row");
  }

  // ---- obtain body text (auto-detect pdf / docx / html / plain text) ----
  let body;
  if (file) {
    if (!existsSync(file)) throw new Error(`File not found: ${file}`);
    body = await extractTextFile(file);
  } else if (url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    body = await extractBytes(buf, url, res.headers.get("content-type") ?? "");
  } else {
    throw new Error("Provide --file or --url");
  }
  if (!body || body.trim().length < 20) throw new Error("Notes body is empty or too short");
  // Some PDFs yield stray control/null bytes (e.g. \u0000) that PostgREST
  // rejects when inserting into a text column. Strip non-printing control chars
  // (keep tab/newline/carriage return) but preserve all real Unicode (Arabic, etc.).
  body = body.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "");

  // ---- idempotency: skip if this exact source_url+title already ingested ----
  const q = `source_url=eq.${enc(sourceUrl)}${title ? `&title=eq.${enc(title)}` : ""}`;
  const existing = await getRows("raw_notes", q);
  if (existing?.length) {
    console.log(`Already ingested (${existing.length} row(s)) — skipping.`);
    return;
  }

  const inserted = await supa("/rest/v1/raw_notes", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ source_id: sourceId, grade, subject, source_url: sourceUrl, title, body, is_processed: false }),
  });

  console.log("── Raw notes ingested ─────────────────────────────");
  console.log(`Grade/Subject : ${grade} · ${subject}`);
  console.log(`Source        : ${source} (${sourceUrl})`);
  console.log(`Title         : ${title ?? "(none)"}`);
  console.log(`Length        : ${body.length} chars`);
  console.log(`Row id        : ${inserted?.[0]?.id}`);
  console.log("────────────────────────────────────────────────────");

  // polite delay for remote sources
  if (url) await sleep(500);
}

function quote(v) {
  v = String(v);
  return v.replace(/['\\]/g, "");
}
/** URL-encode (after removing quotes) for use in a filter value. */
function qenc(v) {
  return enc(quote(v));
}

async function extractTextFile(file) {
  const buf = readFileSync(file);
  return extractBytes(buf, file, "");
}

async function extractBytes(buf, src, contentType) {
  const head = buf.toString("latin1", 0, 8);
  if (head.startsWith("%PDF")) {
    const text = await pdfToText(buf);
    if (text.length < 400) throw new Error(`PDF appears image-only/scanned (little text): ${src}`);
    return text;
  }
  if (buf.length >= 4 && buf.toString("latin1", 0, 4) === "PK\x03\x04") {
    const text = await docxToText(buf);
    if (!text) throw new Error(`DOCX extraction produced no text: ${src}`);
    return text;
  }
  // text / html
  let s = buf.toString("utf8");
  if (/<html/i.test(s) || contentType.includes("html")) return htmlToText(s);
  return s;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});