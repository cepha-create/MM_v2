#!/usr/bin/env node
/**
 * Re-embed ALL note_chunks rows with gte-small (384-dim) — overwrites existing
 * vectors so stored embeddings match the new `Supabase.ai gte-small` query-time
 * embedding in the Edge Functions. Use once after switching the embed model.
 *
 *   node scripts/rag/reembed-all.mjs          # all chunks
 *   node scripts/rag/reembed-all.mjs --limit 20
 */

import { getRows, supa, embedLocal, EMBEDDING_DIM } from "../lib/rag.mjs";

const BATCH = 50;

async function main() {
  let limit = null;
  for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === "--limit") { limit = Number(process.argv[i + 1]); i++; }
  }

  let rows = await getRows("note_chunks", "select=id,body,subject,strand&order=created_at");
  if (!rows?.length) { console.log("No note_chunks found."); return; }
  if (limit) rows = rows.slice(0, limit);

  console.log(`Re-embedding ${rows.length} chunk(s) locally with gte-small (dim=${EMBEDDING_DIM}, batch=${BATCH}). This OVERWRITES existing embeddings.`);

  let ok = 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    const vectors = await embedLocal(batch.map((r) => r.body));
    for (let j = 0; j < batch.length; j++) {
      const id = batch[j].id;
      // Retry up to 3 times on transient network errors (ECONNRESET etc).
      let attempt = 0;
      while (attempt < 3) {
        try {
          await supa(`/rest/v1/note_chunks?id=eq.${id}`, {
            method: "PATCH",
            body: JSON.stringify({ embedding: vectors[j] }),
          });
          break;
        } catch (e) {
          attempt++;
          console.error(`  [retry ${attempt}/3] ${batch[j].subject} · ${batch[j].strand} -> ${e?.message ?? e}`);
          if (attempt < 3) await new Promise((r) => setTimeout(r, 1500));
          else throw e;
        }
      }
      ok++;
      console.log(`  [embed] ${batch[j].subject} · ${batch[j].strand}`);
    }
  }
  console.log(`\nRe-embedded ${ok}. Done.`);
}

main().catch((err) => { console.error(err); process.exit(1); });