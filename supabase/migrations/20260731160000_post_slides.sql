-- Carousel slides for content posts.
--
-- A post keeps its existing shape as the COVER (image_url / title / content) and
-- gains an ordered list of slides. Posts created before this migration simply have
-- zero rows here and are rendered as "cover + one derived slide" on the client, so
-- nothing is lost and no backfill is needed.
--
-- Writes go exclusively through save_post_slides() (SECURITY DEFINER): the table has
-- no INSERT/UPDATE/DELETE policy and the default privileges Supabase grants to
-- anon/authenticated are explicitly revoked below (see the project note about
-- ALTER DEFAULT PRIVILEGES granting ALL on every new public table).

create table if not exists public.post_slides (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  position integer not null,
  background_color text not null default '#1B4551',
  title text,
  content text,
  created_at timestamptz not null default now(),
  constraint post_slides_position_check check (position >= 0 and position < 20),
  constraint post_slides_color_check check (background_color ~* '^#[0-9a-f]{6}$'),
  constraint post_slides_title_len check (title is null or char_length(title) <= 200),
  constraint post_slides_content_len check (content is null or char_length(content) <= 20000)
);

-- Also covers the post_id FK lookup (leading column), so no separate FK index.
create unique index if not exists post_slides_post_id_position_idx
  on public.post_slides (post_id, position);

alter table public.post_slides enable row level security;

drop policy if exists post_slides_select_public on public.post_slides;
create policy post_slides_select_public
  on public.post_slides for select
  to anon, authenticated
  using (true);

revoke all on public.post_slides from anon, authenticated;
grant select on public.post_slides to anon, authenticated;

-- Replaces the whole slide list of a post in one transaction.
-- p_slides is a JSON array ordered as the author arranged them:
--   [{ "background_color": "#1B4551", "title": "...", "content": "<p>..</p>" }, ...]
create or replace function public.save_post_slides(p_post_id uuid, p_slides jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_author uuid;
  v_count integer;
  v_inserted integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_slides is not null and jsonb_typeof(p_slides) <> 'array' then
    raise exception 'p_slides must be a JSON array' using errcode = '22023';
  end if;

  select author_id into v_author from public.posts where id = p_post_id;
  if v_author is null then
    raise exception 'Post not found' using errcode = 'P0002';
  end if;

  if v_author <> v_uid and not (select public.is_admin()) then
    raise exception 'Only the post author can edit its slides' using errcode = '42501';
  end if;

  v_count := coalesce(jsonb_array_length(coalesce(p_slides, '[]'::jsonb)), 0);
  if v_count > 20 then
    raise exception 'A post can have at most 20 slides' using errcode = '22023';
  end if;

  delete from public.post_slides where post_id = p_post_id;

  if v_count > 0 then
    insert into public.post_slides (post_id, position, background_color, title, content)
    select
      p_post_id,
      (t.ord - 1)::integer,
      coalesce(nullif(btrim(t.s ->> 'background_color'), ''), '#1B4551'),
      nullif(btrim(coalesce(t.s ->> 'title', '')), ''),
      nullif(btrim(coalesce(t.s ->> 'content', '')), '')
    from jsonb_array_elements(p_slides) with ordinality as t(s, ord);

    get diagnostics v_inserted = row_count;
  end if;

  return v_inserted;
end;
$$;

revoke all on function public.save_post_slides(uuid, jsonb) from public, anon;
grant execute on function public.save_post_slides(uuid, jsonb) to authenticated;
