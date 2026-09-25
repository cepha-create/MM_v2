-- 00007_create_tutor_sessions.sql
-- Learning-mode session state for the autonomous tutor.
--
-- Each row is one ongoing tutoring conversation for a user + subject + grade.
-- `history` holds the last N turns (JSON array of {role, text}) so the tutor can
-- answer follow-ups without the frontend re-sending the whole thread. `mode`
-- tracks the pedagogical phase (learning today; testing/quiz comes later).
--
-- RLS: a user can only read/write their own sessions. The Edge Function uses the
-- service role (bypasses RLS) but scopes every query by user_id from the JWT.

create table public.tutor_sessions (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users(id) on delete cascade,
  subject           text not null,
  grade             text not null,
  current_topic     text,
  current_strand    text,
  current_sub_strand text,
  mode              text not null default 'learning', -- learning | clarifying (testing later)
  history           jsonb not null default '[]'::jsonb,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index idx_tutor_sessions_user
  on public.tutor_sessions (user_id, updated_at desc);

alter table public.tutor_sessions enable row level security;

create policy "users manage own sessions"
  on public.tutor_sessions
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
