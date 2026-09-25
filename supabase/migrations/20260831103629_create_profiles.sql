-- 00003_create_profiles.sql
-- Profiles links an auth.user to their school plus profile metadata.
-- One-to-one with auth.users. Backend reads profiles -> schools to enforce
-- subscription suspension on every authenticated request.

create table public.profiles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  school_id  uuid not null references public.schools(school_id) on delete cascade,
  full_name  text not null,
  grade      text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is 'Application profile data for each auth user, including school membership.';