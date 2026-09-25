-- 00008_switch_embeddings_to_bge.sql
-- Switch note_chunks embeddings from Gemini (768-dim) to bge-small-en-v1.5 (384-dim).
--
-- The Gemini billing quota was an unsolvable blocker (no card), so embeddings now
-- come from bge-small-en-v1.5:
--   * ingested locally via @xenova/transformers (Xenova/bge-small-en-v1.5)
--   * queries embedded via the Hugging Face feature-extraction endpoint (same weights)
-- Both sides are 384-dim and share the BGE query-prefix rule.

-- Existing Gemini 768-dim vectors are obsolete. Resize the column to 384 and NULL
-- it so embed-chunks re-embeds everything with bge (no stale Gemini vectors).
alter table public.note_chunks
  alter column embedding type vector(384) using null;

-- Drop the old 768-dim ivfflat index and recreate it for 384-dim.
drop index if exists public.idx_note_chunks_embedding;

create index idx_note_chunks_embedding
  on public.note_chunks using ivfflat (embedding vector_cosine_ops)
  with (lists = 100);