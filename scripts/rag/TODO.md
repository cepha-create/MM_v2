# RAG pipeline — status & TODO

## Done (Grade 7, from educationnewshub)
- ✅ `curriculum_strands` loaded for Grades 6–9 (736 / 1126 / 971 / 1043 objectives)
- ✅ Raw notes ingested into `raw_notes` for 6 Grade 7 subjects:
  English, Integrated Science, Mathematics, Pre-Technical (×3), Creative Arts & Sports, Social Studies
- ✅ Plus CRE + Agriculture & Nutrition notes (from teacher.co.ke `.docx`)
- ✅ Classified against KICD objectives → chunks inserted (dropped: garbled Math font, noise)
- ✅ OpenRouter (DeepSeek) integration working for classification
- ✅ **Embeddings COMPLETE — switched to gte-small (384-dim)**
  - Gemini was blocked on billing (no card). Now embeddings run LOCALLY via
    `@xenova/transformers` (`Supabase/gte-small`); queries embed via the built-in
    `Supabase.ai gte-small` runtime (no HF token).
  - **All 307 chunks re-embedded with gte-small** so stored == query space.
- ✅ Query-time retrieval path uses the shared `embedText` (`Supabase.ai gte-small`) in `search-notes` + `tutor`.

## TODO (deferred by design)
- [ ] Deploy `search-notes` + `tutor` Edge Functions (set `OPENROUTER_API_KEY`).
- [ ] Finish classifing remaining CRE / Agriculture notes (DeepSeek upstream was
  rate-limiting; retry when cool). Raw notes stay unprocessed until all chunks tag.
- [ ] Source content for: **Kiswahili** (28 MB oversized), and any remaining gaps.

## Decision: Mathematics = objectives-only (no notes needed)
- **Mathematics (all grades)** does NOT need textbook chunks. The official KICD
  strand → sub-strand → objective map (already loaded for Grade 6–9; Grade 7 has
  129 objectives across Numbers, Algebra, Measurements, Geometry, Data Handling
  & Probability) tells the tutor exactly what to teach. The LLM explains methods
  + generates worked examples from its own knowledge; quizzes auto-generate from
  the objectives. So skip sourcing Math notes entirely.

## Embedding (gte-small) — how it works
- Model: `gte-small`, **384-dim**.
- Ingest (local): `Supabase/gte-small` via `@xenova/transformers`, run by
  `node scripts/rag/embed-chunks-all.mjs` (only rows where embedding is null).
- Query (Edge Function): `Supabase.ai gte-small` (built into the runtime), no
  query-prefix needed — gte-small embeds documents and queries identically.
- Re-embed all rows (after switching models) with `node scripts/rag/reembed-all.mjs`.
- Dependencies: `@xenova/transformers` (local install only; no API/HF token).
- Schema: `note_chunks.embedding` is `vector(384)`; `idx_note_chunks_embedding`
  ivfflat index on cosine ops.

## Next steps
- Deploy `search-notes` + `tutor`, then run a retrieval spot-check (e.g. ask
  "what is photosynthesis?" on Integrated Science).
- Finish CRE / Agriculture classification retries.
- Source Kiswahili + remaining grades (6 & 10).
