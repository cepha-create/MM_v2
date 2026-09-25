alter table public.chats
  add column if not exists strand text,
  add column if not exists sub_strand text;