#!/usr/bin/env node
/**
 * Embed note_chunks (gte-small, 384-dim) and store vectors for pgvector.
 *
 * Processes chunks missing an embedding for a (grade, subject) — or all chunks
 * if no filters given. Batched with a small per-call delay to respect rate
 * limits. Re-runnable / resumable: it only touches rows where embedding is null.
 *
 * Usage:
 *   node scripts/embed-chunks.mjs --grade "Grade 7" --subject "Integrated Science"
 *   node scripts/embed-chunks.mjs            # embed EVERYTHING that lacks a vector
 *   node scripts/embed-chunks.mjs --limit 20
 *
 * Needs no paid API — uses local gte-small via @xenova/transformers.
 */

import { parseArgs, supa, getRows, embedLocal, enc } from "../lib/rag.mjs";

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const grade = args.grade ?? null;
  const subject = args.subject ?? null;
  const limit = args.limit ? Number(args.limit) : null;

  // Filters: embedding is null, plus optional grade/subject.
  const filter = ["embedding=is.null"];
  if (grade) filter.push(`grade=eq.${enc(grade)}`);
  if (subject) filter.push(`subject=eq.${enc(subject)}`);
  let rows = await getRows("note_chunks", `${filter.join("&")}&order=created_at`);
  if (!rows?.length) {
    console.log("No chunks awaiting embeddings.");
    return;
  }
  if (limit) rows = rows.slice(0, limit);
  console.log(`Embedding ${rows.length} chunk(s) with gte-small (${grade ?? "any"} / ${subject ?? "any"}).`);

  let ok = 0;
  for (const row of rows) {
    const vector = (await embedLocal([row.body]))[0];
    // On living pgvector, use STORED representation? No — we PATCH the column.
    await supa(`/rest/v1/note_chunks?id=eq.${row.id}`, {
      method: "PATCH",
      body: JSON.stringify({ embedding: vector }),
    });
    ok++;
    console.log(`  [embed] ${row.id} (${row.subject} · ${row.strand})`);
    if (ok % 5 === 0) await sleep(250); // Gemini rate-limit guard
  }

  console.log("\n── Embed summary ──────────────────────────────────");
  console.log(`Embedded : ${ok}`);
  console.log("──────────────────────────────────────────────────");
  console.log("Done. Chunks are now queryable via match_notes (search-notes function).");
}

function quote(v) {
  return String(v).replace(/['\\]/g, "");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});