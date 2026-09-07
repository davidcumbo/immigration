-- Polls ("Sondagem"). A poll belongs to exactly one post OR one story (never both,
-- never neither). Any authenticated user can create one on their own post/story.
--
-- Lifecycle: expires_at is chosen by the creator at creation time. Once now() > expires_at
-- the poll stops accepting votes (checked in vote_poll) but stays fully visible — final
-- results, "closed" styling — until delete_at, which is ALWAYS expires_at + 3 months,
-- computed here so a client can never send an inconsistent pair. A daily cron job
-- (cleanup_expired_polls) hard-deletes the row once now() > delete_at; cascading FKs
-- take poll_options and poll_votes with it.
--
-- Reads go straight to these tables (RLS SELECT, granted to authenticated only — anon
-- has zero DB access platform-wide since 20260827104755_revoke_all_anon_access_require_authentication.sql).
-- All writes go through SECURITY DEFINER RPCs; the tables carry no INSERT/UPDATE/DELETE
-- grant for any client role (see the project note on ALTER DEFAULT PRIVILEGES granting
-- ALL on every new public table, referenced throughout supabase/migrations).

create table if not exists public.polls (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.posts(id) on delete cascade,
  story_id uuid references public.turismo_posts(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  question text not null,
  allow_multiple boolean not null default false,
  expires_at timestamptz not null,
  -- Authoritative, computed once at INSERT time by create_poll(); this CHECK is the
  -- backstop that makes the invariant true regardless of write path.
  delete_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint polls_question_len check (char_length(btrim(question)) between 1 and 300),
  constraint polls_exactly_one_parent check (
    (post_id is not null and story_id is null) or (post_id is null and story_id is not null)
  ),
  constraint polls_delete_at_matches_expiry check (delete_at = expires_at + interval '3 months')
);

-- Enforces one poll per post / one poll per story. Partial, since a plain
-- UNIQUE(post_id) would treat every NULL as distinct anyway in Postgres.
create unique index if not exists polls_post_id_uidx on public.polls (post_id) where post_id is not null;
create unique index if not exists polls_story_id_uidx on public.polls (story_id) where story_id is not null;
create index if not exists polls_creator_id_idx on public.polls (creator_id);
-- Scanned by the daily cleanup job's WHERE delete_at < now().
create index if not exists polls_delete_at_idx on public.polls (delete_at);

comment on table public.polls is
  'One poll attached to exactly one post or one story (never both). Closes to new votes at expires_at, hard-deleted by cleanup_expired_polls() once now() > delete_at (= expires_at + 3 months, computed at creation).';

create table if not exists public.poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.polls(id) on delete cascade,
  position integer not null,
  label text not null,
  -- Denormalized, trigger-maintained (sync_poll_option_votes_count below) — never
  -- COUNT(*) on read, matching the platform's established counter pattern
  -- (likes_count, companions_count, etc.).
  votes_count integer not null default 0,
  constraint poll_options_label_len check (char_length(btrim(label)) between 1 and 200),
  constraint poll_options_position_check check (position >= 0 and position < 10),
  constraint poll_options_votes_count_nonneg check (votes_count >= 0)
);

create unique index if not exists poll_options_poll_id_position_idx
  on public.poll_options (poll_id, position);

create table if not exists public.poll_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.polls(id) on delete cascade,
  option_id uuid not null references public.poll_options(id) on delete cascade,
  voter_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  -- Defense in depth against a duplicate row for the same (voter, option) pair;
  -- vote_poll's delete-then-insert already prevents this in the normal path.
  constraint poll_votes_unique unique (poll_id, option_id, voter_id)
);

-- Serves vote_poll's "delete this voter's existing rows for this poll" and the
-- client's batched "which option(s) did I vote for" read.
create index if not exists poll_votes_poll_voter_idx on public.poll_votes (poll_id, voter_id);

comment on table public.poll_votes is
  'One row per (voter, chosen option). A voter changing their vote is a delete-then-insert of all their rows for that poll, done transactionally inside vote_poll() — never a partial update.';

-- Denormalized vote counter -------------------------------------------------

create or replace function public.sync_poll_option_votes_count()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
begin
  if TG_OP = 'INSERT' then
    update public.poll_options set votes_count = votes_count + 1 where id = new.option_id;
    return new;
  else
    update public.poll_options set votes_count = greatest(votes_count - 1, 0) where id = old.option_id;
    return old;
  end if;
end;
$fn$;

drop trigger if exists poll_votes_count_sync on public.poll_votes;
create trigger poll_votes_count_sync
  after insert or delete on public.poll_votes
  for each row execute function public.sync_poll_option_votes_count();

-- RLS and grants --------------------------------------------------------------

alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes enable row level security;

drop policy if exists polls_select_authenticated on public.polls;
create policy polls_select_authenticated on public.polls
  for select to authenticated using (true);

drop policy if exists poll_options_select_authenticated on public.poll_options;
create policy poll_options_select_authenticated on public.poll_options
  for select to authenticated using (true);

-- Individual vote rows are NOT public — a voter reads only their own. The creator's
-- full voter list bypasses this entirely via get_poll_results (SECURITY DEFINER).
drop policy if exists poll_votes_select_own on public.poll_votes;
create policy poll_votes_select_own on public.poll_votes
  for select to authenticated using (voter_id = (select auth.uid()));

revoke all on public.polls from public, anon;
revoke all on public.poll_options from public, anon;
revoke all on public.poll_votes from public, anon;
grant select on public.polls to authenticated;
grant select on public.poll_options to authenticated;
grant select on public.poll_votes to authenticated;
-- No INSERT/UPDATE/DELETE grant to authenticated on any of the three — every write
-- goes through create_poll / vote_poll / delete_poll below.

-- RPCs --------------------------------------------------------------------------

-- Creates a poll on an already-inserted post or story. Returns the new poll id.
create or replace function public.create_poll(
  p_post_id uuid,
  p_story_id uuid,
  p_question text,
  p_options text[],
  p_allow_multiple boolean,
  p_expires_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_owner uuid;
  v_poll_id uuid;
  v_question text := btrim(coalesce(p_question, ''));
  v_options text[];
  v_option_count integer;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if (p_post_id is null) = (p_story_id is null) then
    raise exception 'A poll must belong to exactly one post or one story' using errcode = '22023';
  end if;

  if v_question = '' or char_length(v_question) > 300 then
    raise exception 'Invalid poll question' using errcode = '22023';
  end if;

  -- Trim, drop blanks. Duplicate wording between options is a content choice, not
  -- a data-integrity problem, so it is not deduped.
  select array_agg(btrim(x)) filter (where btrim(x) <> '')
    into v_options
    from unnest(coalesce(p_options, '{}'::text[])) x;
  v_option_count := coalesce(array_length(v_options, 1), 0);
  if v_option_count < 2 or v_option_count > 10 then
    raise exception 'A poll needs between 2 and 10 options' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_options) o where char_length(o) > 200) then
    raise exception 'A poll option is too long' using errcode = '22023';
  end if;

  if p_expires_at is null or p_expires_at <= now() then
    raise exception 'Expiration must be in the future' using errcode = '22023';
  end if;
  if p_expires_at > now() + interval '1 year' then
    raise exception 'Expiration is too far in the future' using errcode = '22023';
  end if;

  if p_post_id is not null then
    select author_id into v_owner from public.posts where id = p_post_id;
  else
    select user_id into v_owner from public.turismo_posts where id = p_story_id;
  end if;
  if v_owner is null then
    raise exception 'Post or story not found' using errcode = 'P0002';
  end if;
  if v_owner <> v_uid and not (select public.is_admin()) then
    raise exception 'Only the author can attach a poll' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.polls
     where (p_post_id is not null and post_id = p_post_id)
        or (p_story_id is not null and story_id = p_story_id)
  ) then
    raise exception 'This post already has a poll' using errcode = '23505';
  end if;

  if not public.rec_rate_limit('poll_create', 20, 3600) then
    raise exception 'Too many requests. Please wait and try again.' using errcode = '53400';
  end if;

  insert into public.polls (post_id, story_id, creator_id, question, allow_multiple, expires_at, delete_at)
  values (p_post_id, p_story_id, v_uid, v_question, coalesce(p_allow_multiple, false),
          p_expires_at, p_expires_at + interval '3 months')
  returning id into v_poll_id;

  insert into public.poll_options (poll_id, position, label)
  select v_poll_id, ord - 1, opt
  from unnest(v_options) with ordinality as t(opt, ord);

  return v_poll_id;
end;
$function$;

revoke all on function public.create_poll(uuid, uuid, text, text[], boolean, timestamptz) from public, anon;
grant execute on function public.create_poll(uuid, uuid, text, text[], boolean, timestamptz) to authenticated;

-- Casts (or replaces) the caller's vote. Always a full delete-then-insert of the
-- caller's own rows for this poll, so "changing your vote" and "voting for the
-- first time" are the same code path.
create or replace function public.vote_poll(p_poll_id uuid, p_option_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_allow_multiple boolean;
  v_expires_at timestamptz;
  v_ids uuid[];
  v_count integer;
  v_matched integer;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select allow_multiple, expires_at into v_allow_multiple, v_expires_at
    from public.polls where id = p_poll_id;
  if v_expires_at is null then
    raise exception 'Poll not found' using errcode = 'P0002';
  end if;
  if now() > v_expires_at then
    raise exception 'This poll is closed' using errcode = '22023';
  end if;

  select array_agg(distinct x) into v_ids from unnest(coalesce(p_option_ids, '{}'::uuid[])) x;
  v_count := coalesce(array_length(v_ids, 1), 0);
  if v_count = 0 then
    raise exception 'Select at least one option' using errcode = '22023';
  end if;
  if not v_allow_multiple and v_count > 1 then
    raise exception 'This poll only allows a single choice' using errcode = '22023';
  end if;

  select count(*) into v_matched from public.poll_options
   where poll_id = p_poll_id and id = any(v_ids);
  if v_matched <> v_count then
    raise exception 'Invalid option for this poll' using errcode = '22023';
  end if;

  if not public.rec_rate_limit('poll_vote', 120, 3600) then
    raise exception 'Too many requests. Please wait and try again.' using errcode = '53400';
  end if;

  delete from public.poll_votes where poll_id = p_poll_id and voter_id = v_uid;

  insert into public.poll_votes (poll_id, option_id, voter_id)
  select p_poll_id, x, v_uid from unnest(v_ids) x;

  return jsonb_build_object(
    'ok', true,
    'myOptionIds', to_jsonb(v_ids),
    'options', (
      select jsonb_agg(jsonb_build_object('id', o.id, 'votesCount', o.votes_count) order by o.position)
      from public.poll_options o where o.poll_id = p_poll_id
    )
  );
end;
$function$;

revoke all on function public.vote_poll(uuid, uuid[]) from public, anon;
grant execute on function public.vote_poll(uuid, uuid[]) to authenticated;

-- Creator/admin-only management view: per-option counts/percentages AND the voter
-- list — the one place individual voter identity is ever exposed.
create or replace function public.get_poll_results(p_poll_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_creator uuid;
  v_total integer;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select creator_id into v_creator from public.polls where id = p_poll_id;
  if v_creator is null then
    raise exception 'Poll not found' using errcode = 'P0002';
  end if;
  if v_creator <> v_uid and not (select public.is_admin()) then
    raise exception 'Only the poll creator can view results' using errcode = '42501';
  end if;

  select coalesce(sum(votes_count), 0) into v_total from public.poll_options where poll_id = p_poll_id;

  return (
    select jsonb_build_object(
      'question', p.question,
      'allowMultiple', p.allow_multiple,
      'expiresAt', p.expires_at,
      'deleteAt', p.delete_at,
      'closed', now() > p.expires_at,
      'totalVotes', v_total,
      'options', (
        select jsonb_agg(jsonb_build_object(
          'id', o.id, 'position', o.position, 'label', o.label,
          'votesCount', o.votes_count,
          'percentage', case when v_total = 0 then 0
                         else round(o.votes_count * 100.0 / v_total, 1) end,
          'voters', (
            select coalesce(jsonb_agg(jsonb_build_object(
                     'id', pr.id, 'fullName', pr.full_name, 'avatarUrl', pr.avatar_url,
                     'votedAt', v.created_at
                   ) order by v.created_at desc), '[]'::jsonb)
            from public.poll_votes v
            join public.profiles pr on pr.id = v.voter_id
            where v.option_id = o.id
          )
        ) order by o.position)
        from public.poll_options o where o.poll_id = p_poll_id
      )
    )
    from public.polls p where p.id = p_poll_id
  );
end;
$function$;

revoke all on function public.get_poll_results(uuid) from public, anon;
grant execute on function public.get_poll_results(uuid) to authenticated;

-- Manual early delete — creator or admin, independent of the automatic
-- post-expiry cleanup below. Removes only the poll row; the parent post/story stays.
create or replace function public.delete_poll(p_poll_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_creator uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select creator_id into v_creator from public.polls where id = p_poll_id;
  if v_creator is null then
    raise exception 'Poll not found' using errcode = 'P0002';
  end if;
  if v_creator <> v_uid and not (select public.is_admin()) then
    raise exception 'Only the poll creator can delete it' using errcode = '42501';
  end if;

  delete from public.polls where id = p_poll_id;
  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.delete_poll(uuid) from public, anon;
grant execute on function public.delete_poll(uuid) to authenticated;

-- Cleanup cron job ----------------------------------------------------------
-- NOT latency-sensitive: runs once daily at an off-peak, staggered time. Per this
-- project's incident history, an every-1-minute cron job caused a full site outage
-- on 2026-08-07 — never repeat that. 04:17 is free and unrelated jobs run at 01:00,
-- 03:00, 04:00, 05:00-07:00, 09:00.

create or replace function public.cleanup_expired_polls()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  delete from public.polls where delete_at < now();
end;
$function$;

revoke all on function public.cleanup_expired_polls() from public, anon, authenticated;

select cron.schedule(
  'cleanup-expired-polls',
  '17 4 * * *',
  $$ select public.cleanup_expired_polls(); $$
);

-- turismo_posts media_type widen ---------------------------------------------
-- Same progressive-widening pattern used when 'text' stories were added
-- (20260905200000_story_text_backgrounds.sql).

alter table public.turismo_posts drop constraint if exists turismo_posts_media_type_check;
alter table public.turismo_posts
  add constraint turismo_posts_media_type_check check (media_type in ('image', 'video', 'text', 'poll'));

notify pgrst, 'reload schema';
