-- 00004_rls_and_indexes.sql
-- Row Level Security + performance indexes.
--
-- Access model:
--  * Almost all data flow goes through Edge Functions using the service role,
--    which bypasses RLS. RLS here is a defence-in-depth layer for the client.
--  * schools:   readable by any authenticated user (needed to show school info).
--  * profiles:  a user can read/update only their own row.
--  * admission_numbers: NO policies -> only service-role code (Edge Functions)
--                       can touch it. Never expose these to the client.

alter table public.schools           enable row level security;
alter table public.profiles          enable row level security;
alter table public.admission_numbers enable row level security;

-- ---- schools: authenticated users may read row metadata (name, code). ----
create policy "schools_select_authenticated"
  on public.schools for select
  to authenticated
  using (true);

-- ---- profiles: users manage only their own profile. ----
create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using (auth.uid() = user_id);

create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- admission_numbers intentionally has NO policies.

-- ---- performance indexes (10k+ users) ----
create index idx_admission_numbers_school_id
  on public.admission_numbers (school_id);

create index idx_profiles_school_id
  on public.profiles (school_id);

create index idx_schools_subscription_status
  on public.schools (subscription_status);