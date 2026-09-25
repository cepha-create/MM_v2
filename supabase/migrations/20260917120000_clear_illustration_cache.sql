-- Clear the generated-illustration cache so every diagram regenerates with the
-- new "no text labels" prompt. Previously cached images were produced with the
-- old prompt that asked for "labeled-element placement", which the image model
-- interpreted as rendering (often garbled) text labels inside the diagram.
--
-- We remove (in one statement so the FK between them is satisfied):
--   * message_illustrations rows that point at the old cache,
--   * the generated_illustrations cache rows.
--
-- The old image objects are left in storage (orphaned, harmless): the next
-- upload of the same cache id uses `upsert: true`, so the exact same storage
-- path is overwritten with the new unlabeled image.
--
-- After this, the next request for any concept misses the cache and re-runs the
-- image model with the updated (unlabeled) prompt.

truncate table public.generated_illustrations, public.message_illustrations restart identity;