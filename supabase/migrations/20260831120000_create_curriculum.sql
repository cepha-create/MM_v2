-- 00006_create_curriculum.sql
-- Curriculum → RAG knowledge base.
--
-- Four tables:
--   * curriculum_strands — the authoritative KICD map (grade/subject → strand →
--     sub-strand → specific learning outcome). This is what the LLM classifier
--     matches notes against, and what retrieval filters on.
--   * note_sources       — registry of where raw notes came from (KICD design,
--     cbcteacher, OER, …) incl. licence so we can cite and stay legal.
--   * raw_notes          — scraped/fetched body text BEFORE classification.
--     Kept for audit, debugging and re-tagging without re-scraping.
--   * note_chunks        — final RAG chunks: tagged, embedded (pgvector),
--     scored, with full metadata as filterable columns.
--
-- Retrieval is filtered by grade+subject+strand(+sub-strand) AND ranked by
-- cosine distance on `embedding` (Gemini text-embedding-004 = 768 dims).
--
-- RLS note: this pipeline is written/queried by admin scripts (service role)
-- and later by Edge Functions (service role). There are no client policies
-- here; the frontend never touches these tables directly.

create extension if not exists vector;

-- ---- curriculum_strands: official objective map ----
create table public.curriculum_strands (
  id          uuid primary key default gen_random_uuid(),
  grade       text not null,          -- 'Grade 7'
  subject     text not null,          -- 'Integrated Science'
  strand      text not null,          -- 'Strand 3: Plants and Environment'
  sub_strand  text,                   -- 'Sub-strand 3.2: Photosynthesis' (nullable)
  objective   text not null,          -- official KICD specific learning outcome
  indicators  text[],                 -- optional success criteria / skill indicators
  ordering    integer not null,       -- preserves document order within a subject/grade
  source_url  text,
  created_at  timestamptz not null default now(),
  unique (grade, subject, strand, sub_strand, objective)
);

-- ---- note_sources: where notes came from ----
create table public.note_sources (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,          -- 'kicd_design', 'cbcteacher'
  base_url    text,
  license     text,                   -- 'cc-by', 'proprietary', 'unknown'
  is_approved boolean not null default false,
  notes       text,
  created_at  timestamptz not null default now()
);

-- ---- raw_notes: unclassified scraped text ----
create table public.raw_notes (
  id           uuid primary key default gen_random_uuid(),
  source_id    uuid references public.note_sources(id),
  grade        text,
  subject      text,
  source_url   text not null,
  title        text,
  body         text not null,
  is_processed boolean not null default false,
  fetched_at   timestamptz not null default now()
);

-- ---- note_chunks: final embedded RAG chunks ----
create table public.note_chunks (
  id              uuid primary key default gen_random_uuid(),
  grade           text not null,
  subject         text not null,
  strand          text not null,
  sub_strand      text,
  objective       text not null,
  title           text,
  body            text not null,
  source_url      text,
  source_name     text,
  embedding       vector(384),        -- bge-small-en-v1.5
  alignment_score float,              -- 0.0–1.0 from the classifier
  objective_match text,               -- 'yes' | 'partial' | 'no'
  llm_reason      text,
  metadata        jsonb,
  created_at      timestamptz not null default now()
);

-- ---- indexes ----
create index idx_note_chunks_embedding
  on public.note_chunks using ivfflat (embedding vector_cosine_ops)
  with (lists = 100);

create index idx_note_chunks_filters
  on public.note_chunks (grade, subject, strand, sub_strand);

create index idx_curriculum_strands_grade_subject
  on public.curriculum_strands (grade, subject, ordering);

-- ---- retrieval: match question embedding against note_chunks ----
-- Cosine distance (<=>) is the natural metric on normalized embeddings. We
-- return `1 - distance` as a 0..1 similarity, and the function's WHERE clause
-- filters by grade+subject (+ optional strand/sub-strand) before ranking, so
-- results are both topical (metadata filter) and semantic (vector rank).
create or replace function public.match_notes(
  p_grade             text,
  p_subject           text,
  p_question_embedding vector(384),
  p_strand            text default null,
  p_sub_strand        text default null,
  p_min_score         float default 0.7,
  p_limit             int  default 5
)
returns table (
  id              uuid,
  grade           text,
  subject         text,
  strand          text,
  sub_strand      text,
  objective       text,
  title           text,
  body            text,
  source_url      text,
  source_name     text,
  alignment_score float,
  objective_match text,
  similarity      float
)
language plpgsql
stable
as $$
begin
  return query
    select nc.id,
           nc.grade,
           nc.subject,
           nc.strand,
           nc.sub_strand,
           nc.objective,
           nc.title,
           nc.body,
           nc.source_url,
           nc.source_name,
           nc.alignment_score,
           nc.objective_match,
           (1 - (nc.embedding <=> p_question_embedding))::float as similarity
    from public.note_chunks nc
    where (p_grade is null or nc.grade = p_grade)
      and (p_subject is null or nc.subject = p_subject)
      -- No alignment_score gate: every note chunk is eligible regardless of
      -- its pre-stored curriculum-alignment score. Ranking is purely semantic.
      and (p_strand     is null or nc.strand     = p_strand)
      and (p_sub_strand is null or nc.sub_strand = p_sub_strand)
    order by nc.embedding <=> p_question_embedding
    limit p_limit;
end;
$$;
