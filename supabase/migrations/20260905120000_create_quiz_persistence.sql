-- Shared immutable generated quiz variants.
create table public.quiz_variants (
  id uuid primary key default gen_random_uuid(),
  grade text not null,
  subject text not null,
  strand text not null,
  variant_number int not null default 1,
  questions jsonb not null,
  created_at timestamptz not null default now(),
  unique (grade, subject, strand, variant_number)
);

create index idx_quiz_variants_grade_subject_strand
  on public.quiz_variants (grade, subject, strand);

-- Immutable per-user quiz completion history.
create table public.user_quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  quiz_variant_id uuid not null references public.quiz_variants(id) on delete cascade,
  score int not null,
  total int not null,
  percentage numeric not null,
  completed_at timestamptz not null default now()
);

create index idx_user_quiz_attempts_user
  on public.user_quiz_attempts (user_id);

create index idx_user_quiz_attempts_user_completed
  on public.user_quiz_attempts (user_id, completed_at desc);

alter table public.quiz_variants enable row level security;
alter table public.user_quiz_attempts enable row level security;

create policy "Authenticated users can read quiz variants"
  on public.quiz_variants
  for select
  to authenticated
  using (true);

create policy "Users can read their own quiz attempts"
  on public.user_quiz_attempts
  for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can insert their own quiz attempts"
  on public.user_quiz_attempts
  for insert
  to authenticated
  with check (auth.uid() = user_id);
