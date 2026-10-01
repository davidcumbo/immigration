-- Guardados: collections over the viewer's own saved_items, as on Instagram.
--
-- A saved item (`saved_items`, one row per thing a person bookmarked) can sit in any number of
-- that person's collections. A collection holds references, never copies: removing an item from
-- a collection leaves it saved, deleting a collection leaves every item saved, and un-saving an
-- item removes it from every collection (the FK cascade).
--
-- The owner's rule: at most 20 collections per person. It is enforced here, in the insert
-- trigger, under an advisory lock so two concurrent inserts cannot both see 19 — never only in
-- the client, which is a convenience.

create table public.saved_collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  -- The picture the collection shows; null = the four most recent items as a mosaic. It must be
  -- one of the collection's own items (checked in the trigger below).
  cover_saved_item_id uuid references public.saved_items(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint saved_collections_name_length check (char_length(name) between 1 and 40)
);

-- One name per person, case-insensitively: two "Viagens" side by side are indistinguishable.
create unique index saved_collections_user_name_key on public.saved_collections (user_id, lower(name));
create index saved_collections_user_created_idx on public.saved_collections (user_id, created_at);
create index saved_collections_cover_idx on public.saved_collections (cover_saved_item_id)
  where cover_saved_item_id is not null;

create table public.saved_collection_items (
  collection_id uuid not null references public.saved_collections(id) on delete cascade,
  saved_item_id uuid not null references public.saved_items(id) on delete cascade,
  -- Denormalised owner, so RLS is one comparison instead of a join per row.
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (collection_id, saved_item_id)
);

create index saved_collection_items_collection_added_idx on public.saved_collection_items (collection_id, added_at desc);
create index saved_collection_items_saved_item_idx on public.saved_collection_items (saved_item_id);
create index saved_collection_items_user_idx on public.saved_collection_items (user_id);

-- ── integrity ─────────────────────────────────────────────────────────────────────────────

create or replace function public.saved_collections_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Collapse runs of whitespace and trim, so "  Viagens   2026 " and "Viagens 2026" are one name.
  new.name := btrim(regexp_replace(coalesce(new.name, ''), '\s+', ' ', 'g'));

  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtextextended('saved_collections:' || new.user_id::text, 0));
    if (select count(*) from public.saved_collections c where c.user_id = new.user_id) >= 20 then
      raise exception 'SAVED_COLLECTIONS_LIMIT'
        using errcode = 'P0001', hint = 'A person can have at most 20 collections.';
    end if;
    new.created_at := now();
    new.updated_at := now();
    -- A brand-new collection has no items yet, so it cannot have one as its cover.
    new.cover_saved_item_id := null;
  else
    new.id := old.id;
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    new.updated_at := now();
    if new.cover_saved_item_id is not null
       and new.cover_saved_item_id is distinct from old.cover_saved_item_id
       and not exists (
         select 1 from public.saved_collection_items i
         where i.collection_id = new.id and i.saved_item_id = new.cover_saved_item_id
       ) then
      raise exception 'SAVED_COLLECTION_COVER_NOT_MEMBER' using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

create trigger saved_collections_before_write
  before insert or update on public.saved_collections
  for each row execute function public.saved_collections_before_write();

create or replace function public.saved_collection_items_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- The collection and the saved item must both belong to the row's owner. RLS already pins
  -- user_id to the caller; this pins the two references to the same person, whoever writes.
  if not exists (
    select 1 from public.saved_collections c where c.id = new.collection_id and c.user_id = new.user_id
  ) or not exists (
    select 1 from public.saved_items s where s.id = new.saved_item_id and s.user_id = new.user_id
  ) then
    raise exception 'SAVED_COLLECTION_FORBIDDEN' using errcode = '42501';
  end if;
  new.added_at := now();
  return new;
end;
$$;

create trigger saved_collection_items_before_insert
  before insert on public.saved_collection_items
  for each row execute function public.saved_collection_items_before_insert();

-- An item taken out of a collection can no longer be its cover; fall back to the mosaic.
create or replace function public.saved_collection_items_after_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.saved_collections c
     set cover_saved_item_id = null
   where c.id = old.collection_id
     and c.cover_saved_item_id = old.saved_item_id;
  return null;
end;
$$;

create trigger saved_collection_items_after_delete
  after delete on public.saved_collection_items
  for each row execute function public.saved_collection_items_after_delete();

revoke all on function public.saved_collections_before_write() from public, anon, authenticated;
revoke all on function public.saved_collection_items_before_insert() from public, anon, authenticated;
revoke all on function public.saved_collection_items_after_delete() from public, anon, authenticated;

-- ── access ────────────────────────────────────────────────────────────────────────────────

alter table public.saved_collections enable row level security;
alter table public.saved_collection_items enable row level security;

-- Supabase's default privileges hand new public tables to the API roles; state exactly what
-- each role may do instead. anon: nothing. authenticated: its own rows, through RLS below.
revoke all on public.saved_collections from public, anon, authenticated;
revoke all on public.saved_collection_items from public, anon, authenticated;
grant select, insert, delete on public.saved_collections to authenticated;
grant update (name, cover_saved_item_id) on public.saved_collections to authenticated;
grant select, insert, delete on public.saved_collection_items to authenticated;

create policy "saved_collections_select_own" on public.saved_collections
  for select to authenticated using (user_id = (select auth.uid()));
create policy "saved_collections_insert_own" on public.saved_collections
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "saved_collections_update_own" on public.saved_collections
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "saved_collections_delete_own" on public.saved_collections
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "saved_collection_items_select_own" on public.saved_collection_items
  for select to authenticated using (user_id = (select auth.uid()));
create policy "saved_collection_items_insert_own" on public.saved_collection_items
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "saved_collection_items_delete_own" on public.saved_collection_items
  for delete to authenticated using (user_id = (select auth.uid()));

-- Same compliance lock saved_items carries: an account with a pending demand cannot write.
create policy "compliance_gate_insert_saved_collections" on public.saved_collections
  as restrictive for insert to authenticated
  with check (not (select public.has_pending_compliance()));
create policy "compliance_gate_update_saved_collections" on public.saved_collections
  as restrictive for update to authenticated
  using (not (select public.has_pending_compliance()));
create policy "compliance_gate_insert_saved_collection_items" on public.saved_collection_items
  as restrictive for insert to authenticated
  with check (not (select public.has_pending_compliance()));

-- ── read model ───────────────────────────────────────────────────────────────────────────

-- The Guardados grid in one round trip: every collection with its size and the ids of its four
-- most recent items (the mosaic). SECURITY INVOKER, so RLS is what scopes it to the caller.
create or replace function public.list_saved_collections()
returns table (
  id uuid,
  name text,
  cover_saved_item_id uuid,
  item_count integer,
  preview_saved_item_ids uuid[],
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    c.id,
    c.name,
    c.cover_saved_item_id,
    (select count(*)::integer from public.saved_collection_items i where i.collection_id = c.id),
    array(
      select i.saved_item_id
      from public.saved_collection_items i
      where i.collection_id = c.id
      order by i.added_at desc, i.saved_item_id
      limit 4
    ),
    c.created_at,
    c.updated_at
  from public.saved_collections c
  where c.user_id = (select auth.uid())
  order by c.created_at asc, c.id asc;
$$;

revoke all on function public.list_saved_collections() from public, anon;
grant execute on function public.list_saved_collections() to authenticated;
