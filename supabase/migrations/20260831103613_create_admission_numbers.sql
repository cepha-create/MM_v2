-- 00002_create_admission_numbers.sql
-- One-time-use admission numbers per school. A number may repeat across
-- different schools, but never twice within the same school (composite PK).

create table public.admission_numbers (
  admission_number text not null,
  school_id        uuid not null references public.schools(school_id) on delete cascade,
  is_used          boolean not null default false,
  used_by_user_id  uuid          references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  primary key (admission_number, school_id)
);

comment on table public.admission_numbers is 'Pre-seeded one-time signup tokens per school. is_used prevents reuse.';