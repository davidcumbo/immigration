-- The first-visit guide (docs/guia-primeira-vez.md): glass bubbles that walk a member through the
-- first time they open a page — the Feed's "+" to a first story and to Panfilo.ai, then each page's
-- own chapter. What this migration keeps is WHERE each member is in each chapter, so a chapter
-- finished on one phone never comes back on another, and one left half-way resumes where it stopped.
--
-- WHAT. One row per member and chapter: the step reached and whether the chapter is done. Every
-- member does the guide — accounts created before it included — and it starts the same for all:
-- there is no backfill and no "skipped" state (the owner, 2026-11-07: "O guia deve começar da mesma
-- forma para todos" and "as ações do botão não podem saltar"). "Mais tarde" on a bubble only puts the
-- guide away until the page is opened again; the database never hears of it.
--
-- RULES the database keeps, not the screen:
--   * a chapter is a name from first_visit_guide_chapters(); anything else is refused;
--   * a chapter that is done stays done — set() can never reopen it;
--   * a member reads and writes their own rows only, through the two functions below.
--
-- SWITCH. platform_settings 'first_visit_guide_enabled' (on). Off, get() answers enabled=false and
-- the app shows no bubble anywhere, without a deploy.
--
-- SAFETY. The table is fail-closed: RLS on, no policy, no grant. Account deletion removes the rows
-- (on delete cascade). Until this migration is applied the Worker answers 404 GUIDE_OFF and the app
-- shows nothing (a guide repeated to someone who has seen it is worse than no guide).
--
-- Idempotent. REHEARSE before applying: inside BEGIN … ROLLBACK, then the suites (AGENTS.md);
-- supabase/tests/first_visit_guide.sql runs in CI on a disposable database.

-- ── The chapters ────────────────────────────────────────────────────────────────────────────

create or replace function public.first_visit_guide_chapters()
returns text[]
language sql
immutable
parallel safe
as $$
  -- Keep in step with src/guide/chapters.ts and worker/account/guide.ts.
  select array['feed', 'menu', 'journey', 'interview', 'read_aloud', 'community', 'country_community', 'communities',
               'groups', 'group', 'relationships', 'jobs', 'talent', 'specialists', 'services', 'market',
               'events', 'event_create', 'shorts', 'pins', 'turismo', 'accessibility']::text[]
$$;

comment on function public.first_visit_guide_chapters() is
  'The first-visit guide''s chapters, one per page that has one. A progress row names one of these.';

-- ── The switch ──────────────────────────────────────────────────────────────────────────────

insert into public.platform_settings (key, bool_value)
values ('first_visit_guide_enabled', true)
on conflict (key) do nothing;

-- ── The table ───────────────────────────────────────────────────────────────────────────────

create table if not exists public.first_visit_guide_progress (
  user_id uuid not null references auth.users (id) on delete cascade,
  chapter text not null check (chapter = any (public.first_visit_guide_chapters())),
  step smallint not null default 0 check (step between 0 and 20),
  done boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, chapter)
);

alter table public.first_visit_guide_progress enable row level security;
revoke all on table public.first_visit_guide_progress from public, anon, authenticated;

comment on table public.first_visit_guide_progress is
  'Where each member is in each chapter of the first-visit guide. Reached only through first_visit_guide_get / first_visit_guide_set (as the member). No row means the chapter has not started.';

-- ── As the member ───────────────────────────────────────────────────────────────────────────

create or replace function public.first_visit_guide_get()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'enabled', coalesce((select ps.bool_value from public.platform_settings ps where ps.key = 'first_visit_guide_enabled'), false),
    'chapters', coalesce(
      (select jsonb_object_agg(g.chapter, jsonb_build_object('step', g.step, 'done', g.done))
         from public.first_visit_guide_progress g
        where g.user_id = (select auth.uid())),
      '{}'::jsonb))
$$;

revoke all on function public.first_visit_guide_get() from public, anon;
grant execute on function public.first_visit_guide_get() to authenticated;

comment on function public.first_visit_guide_get() is
  'The signed-in member''s guide: {enabled, chapters: {name: {step, done}}}. A chapter with no row has not started.';

create or replace function public.first_visit_guide_set(p_chapter text, p_step integer, p_done boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_chapter is null or not (p_chapter = any (public.first_visit_guide_chapters())) then
    raise exception 'Unknown guide chapter' using errcode = '22023';
  end if;
  if p_step is null or p_step < 0 or p_step > 20 then
    raise exception 'Guide step out of range' using errcode = '22023';
  end if;

  insert into public.first_visit_guide_progress as g (user_id, chapter, step, done, updated_at)
  values (v_uid, p_chapter, p_step, coalesce(p_done, false), now())
  on conflict (user_id, chapter) do update
    -- Done is for good: a finished chapter keeps its step and never reopens.
    set step = case when g.done then g.step else excluded.step end,
        done = g.done or excluded.done,
        updated_at = case when g.done then g.updated_at else now() end;
  return public.first_visit_guide_get();
end;
$$;

revoke all on function public.first_visit_guide_set(text, integer, boolean) from public, anon;
grant execute on function public.first_visit_guide_set(text, integer, boolean) to authenticated;

comment on function public.first_visit_guide_set(text, integer, boolean) is
  'Records the step the signed-in member reached in a guide chapter, and whether it is done. A done chapter stays done.';
