-- Add a `labels` column to the illustration cache so numbered-diagram callouts
-- can be paired with the real terms. The terms are rendered in crisp HTML on the
-- frontend because the cheap Flux model cannot reliably spell words in-pixels.
alter table public.generated_illustrations
  add column if not exists labels jsonb;

-- Invalidate the cache AGAIN: previously cached images baked garbled text into
-- the pixels. Regeneration uses the numbered-callout prompt (digits only), and
-- the label terms are stored separately in `labels`.
--
-- Rows are removed in one statement (as in the earlier clear migration) so the
-- FK between message_illustrations and generated_illustrations is satisfied.
-- The old image objects are left in storage (orphaned, harmless): the next
-- upload of the same cache id uses `upsert: true` and overwrites that path.
truncate table public.generated_illustrations, public.message_illustrations restart identity;