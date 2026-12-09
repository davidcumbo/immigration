-- Definitive fix for PGRST201 on posts→profiles embeds.
--
-- post_audio_listens was a pure junction (post_id→posts, listener_id→profiles),
-- so PostgREST offered both posts_author_id_fkey and an M2M through this table.
-- Bare author:profiles(...) then 300'd and /post/:id (Guardados) showed
-- «Publicação não encontrada».
--
-- Point listener_id at auth.users (same id as profiles; record_post_audio_listen
-- already uses auth.uid()). The listens table stays private (no client grants);
-- the M2M posts↔profiles relationship disappears from the API schema.

alter table public.post_audio_listens
  drop constraint if exists post_audio_listens_listener_id_fkey;

alter table public.post_audio_listens
  add constraint post_audio_listens_listener_id_fkey
  foreign key (listener_id) references auth.users(id) on delete cascade;

comment on column public.post_audio_listens.listener_id is
  'Authenticated listener (auth.users). References auth.users — not profiles — so PostgREST does not invent a posts↔profiles M2M that breaks author embeds.';

-- Lookups by listener (and Guardados-adjacent “who heard what”).
create index if not exists idx_post_audio_listens_listener
  on public.post_audio_listens (listener_id, listened_at desc);

-- Feed / permalink reads by post stay covered by PK (post_id, listener_id);
-- keep listened_at for admin/chronological scans.
create index if not exists idx_post_audio_listens_post_listened
  on public.post_audio_listens (post_id, listened_at desc);

-- Ask PostgREST to reload relationship cache (Supabase listens for this).
notify pgrst, 'reload schema';

do $$
declare
  v_ref regclass;
begin
  select confrelid::regclass into v_ref
  from pg_constraint
  where conname = 'post_audio_listens_listener_id_fkey'
    and conrelid = 'public.post_audio_listens'::regclass;
  if v_ref is distinct from 'auth.users'::regclass then
    raise exception 'post_audio_listens.listener_id must reference auth.users, got %', v_ref;
  end if;
end $$;
