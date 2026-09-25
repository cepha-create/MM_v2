-- 00005_signup_repository_functions.sql
-- Concurrency-safe signup primitives.
--
-- Signup must atomically "claim" an admission number so two simultaneous
-- submissions cannot both claim the same slot. We do this in Postgres with
-- SELECT ... FOR UPDATE inside a security-definer function.
--
-- Flow (driven by the `signup` Edge Function):
--   1) claim_admission_number -> reserves the slot (is_used = true) and
--      returns a typed code (invalid_school_code / school_suspended /
--      invalid_admission_number / admission_number_used) or ok.
--   2) The Edge Function creates the auth user + profile.
--   3) finalize_admission_number -> binds the slot to the new user id.
--   4) On ANY failure after claim, release_admission_number restores the slot
--      so a genuine student is never permanently locked out by a failed attempt.

-- Claims (reserves) an admission number for a school code in one atomic step.
create or replace function public.claim_admission_number(
  p_school_code text,
  p_admission_number text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_school public.schools%rowtype;
  v_adm    public.admission_numbers%rowtype;
begin
  select * into v_school
  from public.schools
  where school_code = p_school_code;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'invalid_school_code');
  end if;

  if v_school.subscription_status <> 'active' then
    return jsonb_build_object('ok', false, 'code', 'school_suspended');
  end if;

  -- Lock the admission row for the duration of this transaction to prevent
  -- concurrent signups from grabbing the same number.
  select * into v_adm
  from public.admission_numbers
  where admission_number = p_admission_number
    and school_id = v_school.school_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'invalid_admission_number');
  end if;

  if v_adm.is_used then
    return jsonb_build_object('ok', false, 'code', 'admission_number_used');
  end if;

  update public.admission_numbers
     set is_used = true
   where admission_number = v_adm.admission_number
     and school_id = v_adm.school_id;

  return jsonb_build_object(
    'ok', true,
    'school_id', v_school.school_id,
    'admission_number', p_admission_number
  );
end;
$$;

-- Releases a reserved-but-not-finalized admission number (rollback).
create or replace function public.release_admission_number(
  p_school_id uuid,
  p_admission_number text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.admission_numbers
     set is_used = false,
         used_by_user_id = null
   where admission_number = p_admission_number
     and school_id = p_school_id
     and used_by_user_id is null
     and is_used = true;
end;
$$;

-- Finalizes a claim by binding the admission number to the new user account.
create or replace function public.finalize_admission_number(
  p_school_id uuid,
  p_admission_number text,
  p_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.admission_numbers
     set is_used = true,
         used_by_user_id = p_user_id
   where admission_number = p_admission_number
     and school_id = p_school_id;
end;
$$;