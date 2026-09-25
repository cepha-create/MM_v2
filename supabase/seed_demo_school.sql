-- seed_demo_school.sql
-- Idempotent demo data: a school + a handful of admission numbers for local
-- testing. Run in the Supabase SQL editor or via `supabase db`.
--
-- Reset subscription to re-enable access:
--   update public.schools set subscription_status='active' where school_code='DEMO01';
--
-- Suspend the whole school (cuts off every user on their next request):
--   update public.schools set subscription_status='suspended' where school_code='DEMO01';

insert into public.schools (school_code, name, subscription_status, slots_purchased)
values ('DEMO01', 'MwalimuMkononi Demo School', 'active', 100)
on conflict (school_code) do nothing;

insert into public.admission_numbers (admission_number, school_id)
select '2024/' || lpad(n::text, 4, '0'), s.school_id
from generate_series(1, 50) as n
cross join (select school_id from public.schools where school_code = 'DEMO01') s
on conflict (admission_number, school_id) do nothing;