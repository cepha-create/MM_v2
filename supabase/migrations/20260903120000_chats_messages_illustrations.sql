-- 00010_create_chats_messages_illustrations.sql
-- Persistent, cross-device chat storage for the autonomous tutor.
--
-- Model mirrors how GPT-style providers structure conversations:
--   chats (one row per conversation, belongs to one user)
--     └── messages (ordered turns inside a chat, belong to the user)
--         └── message_illustrations (links a message to a generated/cached image)
--   generated_illustrations (GLOBAL read-only cache shared across all users,
--       keyed by sha256(subject:grade:topic) so one distinct concept = one image)
--
-- RLS: A user can only see/write their OWN chats, messages, and message
-- illustrations. The illustration cache is world-readable (shared) but only
-- writable via the service role (Edge Function). Storage bucket `generated_images`
-- is public-read with object-level RLS.

-- ---------------------------------------------------------------------------
-- chats
-- ---------------------------------------------------------------------------
create table public.chats (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  title      text not null default 'New chat',
  subject    text not null,
  grade      text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_chats_user_updated
  on public.chats (user_id, updated_at desc);

-- ---------------------------------------------------------------------------
-- messages
-- ---------------------------------------------------------------------------
create table public.messages (
  id          uuid primary key default gen_random_uuid(),
  chat_id     uuid not null references public.chats(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        text not null check (role in ('user', 'assistant', 'system')),
  text        text not null,
  sources     jsonb not null default '[]'::jsonb,
  suggestions jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now()
);

create index idx_messages_chat_created
  on public.messages (chat_id, created_at desc);

-- ---------------------------------------------------------------------------
-- generated_illustrations (global cache)
-- ---------------------------------------------------------------------------
create table public.generated_illustrations (
  id           text primary key,          -- sha256(subject:grade:topic_key)
  img_id       text not null,
  storage_path text not null,
  subject      text not null,
  grade        text not null,
  topic_key    text not null,
  prompt       text,
  created_at   timestamptz not null default now()
);

create index idx_generated_illustrations_lookup
  on public.generated_illustrations (subject, grade, topic_key);

-- ---------------------------------------------------------------------------
-- message_illustrations (link a message to a generated/cached image)
-- ---------------------------------------------------------------------------
create table public.message_illustrations (
  id              uuid primary key default gen_random_uuid(),
  message_id      uuid not null references public.messages(id) on delete cascade,
  chat_id         uuid not null references public.chats(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade,
  illustration_id text not null references public.generated_illustrations(id),
  created_at      timestamptz not null default now()
);

create index idx_message_illustrations_chat
  on public.message_illustrations (chat_id, created_at);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.chats enable row level security;
alter table public.messages enable row level security;
alter table public.generated_illustrations enable row level security;
alter table public.message_illustrations enable row level security;

create policy "users own chats"
  on public.chats for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "users own messages"
  on public.messages for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "users own message illustrations"
  on public.message_illustrations for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Illustration cache is shared (read for everyone, write only via service role).
create policy "users read illustration cache"
  on public.generated_illustrations for select
  using (true);

-- ---------------------------------------------------------------------------
-- Storage bucket: generated_images (public-read, service-role write only)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('generated_images', 'generated_images', true, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- Public read for authenticated users (serves the images to the app).
create policy "public read generated_images"
  on storage.objects for select
  using (bucket_id = 'generated_images');

-- Writes are done by the Edge Function via the service role (bypasses RLS).

-- ---------------------------------------------------------------------------
-- Realtime: allow the frontend to subscribe to new messages / chats (cross-device).
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.chats;