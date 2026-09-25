update public.chats
set subject = split_part(source_label, ' · ', 1)
where source_label is not null
  and split_part(source_label, ' · ', 1) <> ''
  and subject = 'Integrated Science';