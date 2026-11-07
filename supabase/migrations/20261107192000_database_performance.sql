-- Database performance: the costs the 2026-11-07 production audit measured on the live database
-- (pg_stat_statements, pg_stat_user_tables, pg_index, EXPLAIN ANALYZE as the read-only role). Every
-- function below starts from its PRODUCTION body (pg_get_functiondef) and changes only what the cost
-- needs; signatures, owners, SECURITY DEFINER, search_path and grants are kept (CREATE OR REPLACE keeps
-- the ACL). Nothing here changes who can read or write what, or what a stored number means.
--
-- Runs as ONE transaction. Every table touched is small in production (n_live_tup on 2026-11-07:
-- path_signal_events 31,696; short_view_events 9,247; journey_ai_instruction_usage 4,377; every other
-- table below 400), so plain CREATE INDEX / DROP INDEX / REINDEX take milliseconds under their locks and
-- no step needs CREATE INDEX CONCURRENTLY or a file run outside a transaction.
--
-- 1. Row policies that called a SECURITY DEFINER predicate once per row. 26 policies on 16 tables called
--    is_admin(), worker_has_permission(text), current_user_id() or auth.uid() bare. The first two are
--    SECURITY DEFINER and current_user_id() carries SET search_path, so none can be inlined: each ran its
--    own user_roles / workers lookup, with a configuration save and restore, for every row the policy
--    looked at. The credits page paid ~17 ms of policy evaluation for 388 ledger rows (0.95 ms without
--    RLS), growing with every member's AI usage, not the caller's. Each of these functions depends only
--    on the session (the token's claims and the caller's own rows in user_roles / workers), never on the
--    row, so `(select f())` returns the same value, evaluated once per statement as an initplan.
--    The rewrite is done from the policy's CURRENT expression in pg_policies, not from a copy written
--    here: it only wraps the bare calls, so it cannot undo a change another migration made to the same
--    policy (admin_user_messages_insert in 20261107190500, the AI credit catalogue policies and
--    user_roles_modify_admin in 20261107193000), whatever order the files are applied in. Policies that
--    are already wrapped are left as they are. The member-facing policies named in the earlier
--    migration-level review (comment_likes, journey_chat_starred_messages, turismo_journey_*) are already
--    wrapped in production and need nothing.
--    The credits ledger still reads every member's rows under RLS until the site filters by its own user
--    (src/lib/creditsClient.ts getTransactions / getPurchases); after that the existing
--    idx_ai_credit_transactions_user_created and idx_ai_credit_purchases_user serve it.
--
-- 2. rec_recommend classified pending entities on every request. For every surface but the home feed it
--    ran rec_classify_pending(kind, 3): a UNION ALL over the whole entity table anti-joined to
--    path_content_tags, ordered by created_at, to find (almost always) nothing — every community and
--    profile is already tagged. The cost grows with the profiles and groups tables, not with the request.
--    The lazy classification stays, but runs at most once per kind every 30 seconds, with a budget of 10
--    instead of 3; a concurrent request skips instead of waiting (FOR UPDATE SKIP LOCKED). A new entity is
--    still tagged on its first recorded interaction (rec_record_events -> rec_classify_entity), and
--    otherwise within 30 seconds of the next request for its surface. rec_classify_sweeps holds one row
--    per kind; no client role can read or write it (RLS on, no policy, no grant).
--
-- 3. The e-mail dispatcher read the whole notifications table every 5 minutes.
--    dispatch_pending_notification_emails() selects `email_status = 'pending' ... order by created_at
--    limit 50`; no index covered email_status, and rows never return to 'pending' (the default is
--    'skip'), so each tick re-read every notification ever written. A partial index on created_at for the
--    pending rows matches the predicate and the order, and stays as small as the queue.
--
-- 4. bookings carried two indexes that are prefixes of others: idx_bookings_user_id (user_id) of
--    bookings_user_starts_idx (user_id, starts_at) and idx_bookings_business_id (business_id) of
--    bookings_business_starts_idx (business_id, starts_at). Both are dropped; the foreign keys and every
--    lookup by user or business keep a leading-column index.
--    The remaining indexes of bookings and notifications are about 1000x their data: a synthetic load
--    (insert ... generate_series(0, 4999), 8 runs) was executed in production and rolled back, and the
--    rolled-back rows left their btree pages behind (bookings: 29 live rows, 16 kB of heap, 36 MB of
--    indexes, bookings_pkey alone 21 MB; notifications: 227 rows, 176 kB of heap, 17 MB of indexes).
--    Every insert walks those trees and every autovacuum reads them in full. Both tables are rebuilt with
--    plain REINDEX TABLE at the end of this file (the only form that also rebuilds the bookings_no_overlap
--    exclusion index; REINDEX CONCURRENTLY skips exclusion indexes). It takes SHARE on the table and
--    ACCESS EXCLUSIVE on its indexes until COMMIT, which is why it is the last statement before the
--    self-check: for these sizes the hold is well under a second. Synthetic loads run only against the
--    disposable test databases (supabase/tests/run_*_db_tests.sh), never against production.
--
-- 5. increment_turismo_views rewrote the story row on every open. Each open by anyone, the author and
--    repeat viewers included, took the story row's lock, recounted its views, wrote a new row version and
--    ran the text-safety trigger, so a popular story became one hot row and a loop of the RPC wrote
--    without limit. The stored number stays a recount of the rows behind it (so it still heals itself
--    when a deleted profile's view rows cascade away), but the story row is written only when the number
--    actually changes, and a repeat view by the same member refreshes viewed_at at most once a minute
--    (the author's viewer list shows it as relative time). What views_count counts is unchanged: distinct
--    viewers other than the author.
--
-- 6. ad_delivery_events.ad_unit_id (ON DELETE CASCADE from ad_units) had no index leading with it, so
--    every creative removed from a draft by ads_save_campaign ran a cascaded delete that scans the whole
--    impression log. Indexed.
--
-- 7. group_members carried 9 indexes for two columns. Dropped: idx_group_members_user_group (identical to
--    group_members_user_group_idx), group_members_group_user_idx (identical to the UNIQUE
--    group_members_group_id_user_id_key, which the planner uses instead), idx_group_members_user_id and
--    idx_group_members_group_id (prefixes of those two), idx_group_members_group_user_role and
--    idx_group_members_group_role (0 scans). idx_group_members_user_group, idx_group_members_group_user_role
--    and idx_group_members_group_role exist only in production (no migration creates them). Kept: the
--    primary key, the unique (group_id, user_id) and (user_id, group_id).
--
-- 8. Foreign keys without an index. path_signal_events.post_id (ON DELETE SET NULL from posts) had only
--    (user_id, post_id), so deleting a post scanned the signal log; indexed where set.
--    short_view_events_user_id_idx and short_view_events_business_page_id_idx exist in production but
--    in no migration; they are recorded here (IF NOT EXISTS: a no-op in production).
--
-- ROLLBACK: every step is a pure performance change. To revert: re-create the dropped indexes (their
-- production definitions: idx_bookings_user_id (user_id), idx_bookings_business_id (business_id) on
-- bookings; on group_members idx_group_members_user_group (user_id, group_id), group_members_group_user_idx
-- (group_id, user_id), idx_group_members_user_id (user_id), idx_group_members_group_id (group_id),
-- idx_group_members_group_user_role (group_id, user_id, role), idx_group_members_group_role
-- (group_id, role); all btree, none partial or unique); restore the two function bodies from pg_get_functiondef of the previous
-- version; drop table rec_classify_sweeps after restoring rec_recommend; the policy wrapping needs no
-- rollback (same results).

set local lock_timeout = '5s';

-- 1. Row policies: one evaluation per statement ------------------------------------------------------

do $policies$
declare
  -- A bare call of a session-only predicate, not already the body of a scalar subquery
  -- (pg_get_expr writes those as "( SELECT f() AS f)"), not a longer name ending in the same word,
  -- and not schema-qualified by anything other than public (auth.uid() is matched as a whole).
  v_re constant text := $re$(?<!SELECT )(?<![.\w])(auth\.uid\(\)|(?:public\.)?(?:is_admin|worker_has_permission|current_user_id)\((?:'[^']*'::text)?\))$re$;
  v_targets constant text[][] := array[
    ['accommodations',               'accommodations_delete'],
    ['activation_requests',          'activation_requests_select_worker'],
    ['admin_user_messages',          'admin_user_messages_delete'],
    ['admin_user_messages',          'admin_user_messages_insert'],
    ['admin_user_messages',          'admin_user_messages_select'],
    ['ai_credit_costs',              'Admins can manage AI credit costs'],
    ['ai_credit_packages',           'Admins can manage AI credit packages'],
    ['ai_credit_packages',           'Authenticated users can view active AI credit packages'],
    ['ai_credit_purchases',          'Users can view their own AI credit purchases'],
    ['ai_credit_purchases',          'ai_credit_purchases_select_worker'],
    ['ai_credit_transactions',       'Users can view their own AI credit transactions'],
    ['ai_credit_transactions',       'ai_credit_transactions_select_worker'],
    ['ai_credit_wallets',            'Users can view their own AI credit wallet'],
    ['ai_credit_wallets',            'ai_credit_wallets_select_worker'],
    ['blog_posts',                   'blog_posts_select_worker'],
    ['geo_pins',                     'geo_pins_select_worker_reports'],
    ['interactive_menus',            'interactive_menus_select_worker_approvals'],
    ['journey_ai_instruction_usage', 'Admins can view instruction usage'],
    ['journey_ai_instruction_usage', 'journey_ai_instruction_usage_select_worker'],
    ['journey_ai_instructions',      'journey_ai_instructions_select_worker'],
    ['messages',                     'messages_delete_authenticated'],
    ['messages',                     'messages_select_authenticated'],
    ['messages',                     'messages_update_authenticated'],
    ['reports',                      'reports_select_worker'],
    ['turismo_story_uploads',        'own story uploads are readable'],
    ['user_roles',                   'user_roles_modify_admin']
  ];
  v_path text := current_setting('search_path');
  v_qual text;
  v_check text;
  v_new_qual text;
  v_new_check text;
  v_sql text;
  i int;
begin
  -- Deparse every name schema-qualified, so the rewritten text means the same objects when parsed back.
  perform set_config('search_path', 'pg_catalog', true);

  for i in 1 .. array_length(v_targets, 1) loop
    select p.qual, p.with_check into v_qual, v_check
      from pg_catalog.pg_policies p
     where p.schemaname = 'public' and p.tablename = v_targets[i][1] and p.policyname = v_targets[i][2];
    if not found then
      raise notice 'performance: policy % on % not found, nothing to wrap', v_targets[i][2], v_targets[i][1];
      continue;
    end if;

    v_new_qual := regexp_replace(v_qual, v_re, '(select \1)', 'g');
    v_new_check := regexp_replace(v_check, v_re, '(select \1)', 'g');
    v_sql := null;
    if v_new_qual is distinct from v_qual then
      v_sql := format(' using (%s)', v_new_qual);
    end if;
    if v_new_check is distinct from v_check then
      v_sql := coalesce(v_sql, '') || format(' with check (%s)', v_new_check);
    end if;
    if v_sql is not null then
      execute format('alter policy %I on public.%I', v_targets[i][2], v_targets[i][1]) || v_sql;
    end if;
  end loop;

  perform set_config('search_path', v_path, true);

  -- Every listed policy that exists is now free of bare calls.
  perform set_config('search_path', 'pg_catalog', true);
  for i in 1 .. array_length(v_targets, 1) loop
    if exists (
      select 1 from pg_catalog.pg_policies p
       where p.schemaname = 'public' and p.tablename = v_targets[i][1] and p.policyname = v_targets[i][2]
         and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ~ v_re
    ) then
      raise exception 'performance: policy % on % still calls a predicate per row', v_targets[i][2], v_targets[i][1];
    end if;
  end loop;
  perform set_config('search_path', v_path, true);
end
$policies$;

-- 2. rec_recommend: classify pending entities at most once per kind every 30 seconds -----------------

create table if not exists public.rec_classify_sweeps (
  kind text primary key,
  last_at timestamptz not null default '-infinity'
);
alter table public.rec_classify_sweeps enable row level security;
revoke all on table public.rec_classify_sweeps from public, anon, authenticated;

-- The kinds rec_recommend's CASE produces, except 'post' (the home feed classifies nothing here).
insert into public.rec_classify_sweeps (kind)
values ('specialist'), ('service'), ('community'), ('profile'), ('job'),
       ('accommodation'), ('event'), ('blog'), ('story')
on conflict (kind) do nothing;

create or replace function public.rec_recommend(p_surface text, p_limit integer default 12, p_offset integer default 0)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_kind text;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if not public.rec_rate_limit('rec_read', 120, 60) then
    raise exception 'Too many requests. Please wait and try again.' using errcode = '53400';
  end if;

  v_kind := case p_surface
    when 'specialists' then 'specialist' when 'services' then 'service'
    when 'communities' then 'community' when 'people' then 'profile'
    when 'jobs' then 'job' when 'accommodation' then 'accommodation'
    when 'events' then 'event' when 'blog' then 'blog'
    when 'stories' then 'story' when 'home_feed' then 'post' end;

  -- One sweep per kind every 30 seconds; a request that finds the sweep due but taken skips it.
  if v_kind is not null and v_kind not in ('post', 'short') then
    update public.rec_classify_sweeps s
       set last_at = now()
     where s.kind = (select k.kind from public.rec_classify_sweeps k
                      where k.kind = v_kind and k.last_at < now() - interval '30 seconds'
                      for update skip locked);
    if found then
      perform public.rec_classify_pending(v_kind, 10);
    end if;
  end if;

  return case p_surface
    when 'specialists'   then public.rec_surface_specialists(p_limit, p_offset)
    when 'services'      then public.rec_surface_services(p_limit, p_offset)
    when 'communities'   then public.rec_surface_communities(p_limit, p_offset)
    when 'people'        then public.rec_surface_people(p_limit, p_offset)
    when 'jobs'          then public.rec_surface_jobs(p_limit, p_offset)
    when 'accommodation' then public.rec_surface_accommodation(p_limit, p_offset)
    when 'events'        then public.rec_surface_events(p_limit, p_offset)
    when 'blog'          then public.rec_surface_blog(p_limit, p_offset)
    when 'stories'       then public.rec_surface_stories(p_limit)
    when 'home_feed'     then public.rec_feed_posts(p_limit, p_offset)
    when 'help_requests' then public.rec_surface_help_requests(p_limit, p_offset)
    else jsonb_build_object('surface', p_surface, 'personalized', false, 'items', '[]'::jsonb)
  end;
end;
$function$;

-- 3. The e-mail dispatcher reads only the pending queue ----------------------------------------------

create index if not exists notifications_email_pending_idx
  on public.notifications (created_at)
  where email_status = 'pending';

-- 4. bookings: prefix-redundant indexes ---------------------------------------------------------------

drop index if exists public.idx_bookings_user_id;      -- prefix of bookings_user_starts_idx (user_id, starts_at)
drop index if exists public.idx_bookings_business_id;  -- prefix of bookings_business_starts_idx (business_id, starts_at)

-- 5. increment_turismo_views: write the story row only when its count changes -------------------------

create or replace function public.increment_turismo_views(post_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
#variable_conflict use_column
declare
  -- Read the parameter ONCE, explicitly qualified, then never touch it again. Every
  -- statement below uses v_post_id, which cannot collide with any column name.
  v_post_id   uuid := increment_turismo_views.post_id;
  v_viewer_id uuid := auth.uid();
  v_owner_id  uuid;
begin
  if v_post_id is null then
    return;
  end if;

  select tp.user_id into v_owner_id
  from public.turismo_posts tp
  where tp.id = v_post_id;

  if not found then
    return;
  end if;

  -- An author viewing their own story is not a view. Same rule every story product uses,
  -- and the reason a lone tester always sees zero. A repeat view refreshes viewed_at at
  -- most once a minute; it never adds a row.
  if v_viewer_id is not null and v_viewer_id is distinct from v_owner_id then
    insert into public.turismo_post_views (post_id, viewer_id)
    values (v_post_id, v_viewer_id)
    on conflict (post_id, viewer_id)
    do update set viewed_at = now()
    where turismo_post_views.viewed_at < now() - interval '1 minute';
  end if;

  -- Recounted rather than incremented, so the stored number can never drift from the rows
  -- that back it (view rows also leave with a deleted profile). The story row is written
  -- (locked, new version, text-safety trigger) only when the number actually changes.
  update public.turismo_posts tp
  set views_count = c.n
  from (
    select count(*)::integer as n
    from public.turismo_post_views v
    where v.post_id = v_post_id
  ) c
  where tp.id = v_post_id
    and tp.views_count is distinct from c.n;
end;
$function$;

-- 6. ad_delivery_events: the cascade from ad_units ----------------------------------------------------

create index if not exists ad_delivery_events_ad_unit_idx
  on public.ad_delivery_events (ad_unit_id);

-- 7. group_members: one index per column set ----------------------------------------------------------

drop index if exists public.idx_group_members_user_group;       -- identical to group_members_user_group_idx (production only)
drop index if exists public.group_members_group_user_idx;       -- identical to UNIQUE group_members_group_id_user_id_key
drop index if exists public.idx_group_members_user_id;          -- prefix of group_members_user_group_idx
drop index if exists public.idx_group_members_group_id;         -- prefix of group_members_group_id_user_id_key
drop index if exists public.idx_group_members_group_user_role;  -- 0 scans (production only)
drop index if exists public.idx_group_members_group_role;       -- 0 scans (production only)

-- The (user_id, group_id) index the membership lookups use; recorded for databases built from the
-- migrations in case 20260906090600 was not part of the build.
create index if not exists group_members_user_group_idx on public.group_members (user_id, group_id);

-- 8. Foreign keys without an index --------------------------------------------------------------------

create index if not exists path_signal_events_post_idx
  on public.path_signal_events (post_id)
  where post_id is not null;

create index if not exists short_view_events_user_id_idx
  on public.short_view_events (user_id);
create index if not exists short_view_events_business_page_id_idx
  on public.short_view_events (business_page_id);

-- 4. Rebuild the bloated indexes of bookings and notifications. Last, so their locks are held only until
-- the self-check and COMMIT. Repeating it is harmless.

reindex table public.bookings;
reindex table public.notifications;

-- Self-check: the migration aborts unless every change is in place and nothing a caller needs moved.
do $check$
declare
  v_def text;
begin
  -- 2. The sweep table is closed to clients; the dispatcher keeps its grants.
  if not (select c.relrowsecurity from pg_class c where c.oid = 'public.rec_classify_sweeps'::regclass)
     or has_table_privilege('authenticated', 'public.rec_classify_sweeps', 'select')
     or has_table_privilege('authenticated', 'public.rec_classify_sweeps', 'update')
     or has_table_privilege('anon', 'public.rec_classify_sweeps', 'select') then
    raise exception 'performance: rec_classify_sweeps is reachable by a client role';
  end if;
  if (select count(*) from public.rec_classify_sweeps) < 9 then
    raise exception 'performance: rec_classify_sweeps is missing a kind';
  end if;
  v_def := pg_get_functiondef('public.rec_recommend(text,integer,integer)'::regprocedure);
  if position('rec_classify_sweeps' in v_def) = 0 or position('rec_rate_limit(''rec_read''' in v_def) = 0 then
    raise exception 'performance: rec_recommend is not the throttled sweep version';
  end if;
  if not has_function_privilege('authenticated', 'public.rec_recommend(text,integer,integer)', 'execute') then
    raise exception 'performance: rec_recommend lost its grant to authenticated';
  end if;

  -- 5. The story view counter.
  v_def := pg_get_functiondef('public.increment_turismo_views(uuid)'::regprocedure);
  if position('views_count is distinct from c.n' in v_def) = 0 then
    raise exception 'performance: increment_turismo_views still writes the story row on every open';
  end if;
  if not has_function_privilege('authenticated', 'public.increment_turismo_views(uuid)', 'execute')
     or has_function_privilege('anon', 'public.increment_turismo_views(uuid)', 'execute') then
    raise exception 'performance: increment_turismo_views grants changed';
  end if;

  -- 3, 6, 8. The new indexes.
  if to_regclass('public.notifications_email_pending_idx') is null
     or to_regclass('public.ad_delivery_events_ad_unit_idx') is null
     or to_regclass('public.path_signal_events_post_idx') is null
     or to_regclass('public.short_view_events_user_id_idx') is null
     or to_regclass('public.short_view_events_business_page_id_idx') is null then
    raise exception 'performance: an index is missing';
  end if;

  -- 4, 7. The redundant indexes are gone, and every column set they served keeps a leading index.
  if to_regclass('public.idx_bookings_user_id') is not null
     or to_regclass('public.idx_bookings_business_id') is not null
     or to_regclass('public.idx_group_members_user_group') is not null
     or to_regclass('public.group_members_group_user_idx') is not null
     or to_regclass('public.idx_group_members_user_id') is not null
     or to_regclass('public.idx_group_members_group_id') is not null
     or to_regclass('public.idx_group_members_group_user_role') is not null
     or to_regclass('public.idx_group_members_group_role') is not null then
    raise exception 'performance: a redundant index is still present';
  end if;
  if not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
                  where i.indrelid = 'public.bookings'::regclass and a.attname = 'user_id')
     or not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
                     where i.indrelid = 'public.bookings'::regclass and a.attname = 'business_id'
                       and i.indpred is null and i.indisvalid)
     or not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
                     where i.indrelid = 'public.group_members'::regclass and a.attname = 'user_id')
     or not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
                     where i.indrelid = 'public.group_members'::regclass and a.attname = 'group_id' and i.indisunique) then
    raise exception 'performance: a lookup lost its leading-column index';
  end if;
  if exists (select 1 from pg_index i
              where i.indrelid in ('public.bookings'::regclass, 'public.notifications'::regclass,
                                   'public.group_members'::regclass, 'public.ad_delivery_events'::regclass,
                                   'public.path_signal_events'::regclass, 'public.short_view_events'::regclass)
                and not (i.indisvalid and i.indisready)) then
    raise exception 'performance: an index of a touched table is invalid';
  end if;
end
$check$;
