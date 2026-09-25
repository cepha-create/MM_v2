alter table public.chats
  add column if not exists source_label text;
