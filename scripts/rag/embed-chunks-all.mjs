#!/usr/bin/env node
/**
 * Embed ALL note_chunks rows missing an embedding, programmatically — avoids
 * shell-quoting multi-word args.
 *
 *   node scripts/rag/embed-chunks-all.mjs --limit 20
 *
 * Uses gte-small (384-dim) run LOCALLY via @xenova/transformers, so it
 * has no quota / no paid API. Re-runnable: only touches rows where embedding is
 * null.
 */

import { getRows, supa, embedLocal, EMBEDDING_DIM } from "../lib/rag.mjs";

const BATCH = 50;

async function main() {
  let limit = null;
  for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === "--limit") { limit = Number(process.argv[i + 1]); i++; }
  }

  let rows = await getRows("note_chunks", "embedding=is.null&select=id,body,subject,strand&order=created_at");
  if (!rows?.length) { console.log("No chunks awaiting embeddings."); return; }
  if (limit) rows = rows.slice(0, limit);
  console.log(`Embedding ${rows.length} chunk(s) locally with gte-small (dim=${EMBEDDING_DIM}, batch=${BATCH}).`);

  let ok = 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    const vectors = await embedLocal(batch.map((r) => r.body));
    for (let j = 0; j < batch.length; j++) {
      await supa(`/rest/v1/note_chunks?id=eq.${batch[j].id}`, {
        method: "PATCH",
        body: JSON.stringify({ embedding: vectors[j] }),
      });
      ok++;
      console.log(`  [embed] ${batch[j].subject} · ${batch[j].strand}`);
    }
  }
  console.log(`\nEmbedded ${ok}. Done.`);
}

main().catch((err) => { console.error(err); process.exit(1); });