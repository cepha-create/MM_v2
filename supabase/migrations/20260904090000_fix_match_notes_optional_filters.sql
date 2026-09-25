-- Keep null grade/subject filters broad for tutor topic search.
create or replace function public.match_notes(
  p_grade             text,
  p_subject           text,
  p_question_embedding vector(384),
  p_strand            text default null,
  p_sub_strand        text default null,
  p_min_score         float default 0.7,
  p_limit             int default 5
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
      and (p_strand is null or nc.strand = p_strand)
      and (p_sub_strand is null or nc.sub_strand = p_sub_strand)
      and (p_min_score is null or (1 - (nc.embedding <=> p_question_embedding)) >= p_min_score)
    order by nc.embedding <=> p_question_embedding
    limit p_limit;
end;
$$;
