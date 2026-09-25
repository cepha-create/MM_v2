-- 00001_create_schools.sql
-- Schools table: the top-level tenant. Flipping `subscription_status` here
-- cuts off every user from that school on their next authenticated request.

create type public.subscription_status as enum ('active', 'suspended', 'expired');

create table public.schools (
  school_id           uuid primary key default gen_random_uuid(),
  school_code         text not null unique,
  name                text not null,
  subscription_status public.subscription_status not null default 'active',
  slots_purchased     integer not null default 0 check (slots_purchased >= 0),
  created_at          timestamptz not null default now()
);

-- Comment to help future readers understand intent.
comment on table public.schools is 'Each school is a tenant. subscription_status controls global access for all its users.';