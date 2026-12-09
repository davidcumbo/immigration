-- Guardados keyset pages: user_id + created_at (+ id) and optional item_type filter.
-- Collection pages already have (collection_id, added_at DESC).

create index if not exists idx_saved_items_user_created
  on public.saved_items (user_id, created_at desc, id desc);

create index if not exists idx_saved_items_user_type_created
  on public.saved_items (user_id, item_type, created_at desc, id desc);
