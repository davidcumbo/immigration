-- Derived recommendation rows die with their entity, not 120 days later.
--
-- path_content_tags, path_signal_events and recommendation_exposures point at an entity by
-- (kind, id) with no foreign key — deliberately, since 20260904090000: the classifier RPCs own
-- that integrity, and a story or a job must be deletable without a cascade rewriting the
-- engine's tables. The other half was missing: nothing removed those rows when the entity
-- went. A story lives 24–48 h and is swept nightly, but its tag stayed forever, its exposures
-- 45 days and its signals 120 days (owner, 2026-10-08: "não guarde mais até 120 dias").
-- Measured that morning in production: 71 tags, 5 468 signals and 256 exposures of expired
-- stories, plus 20 signals and 3 exposures of jobs from the retired `jobs` table.
--
-- rec_purge_orphans() deletes the rows whose entity no longer exists, for every kind, with
-- the same kind → table map rec_classify_entity uses. Signals are rolled into the metrics
-- first and only deleted at or below the rollup watermark, so the dashboards never lose an
-- event (the rule rec_prune_retention already follows). It runs inside the nightly story
-- sweep — the statement that creates most orphans — and, with a small budget, on the
-- amortised maintenance hook, so a deleted job or group is cleaned within the day. No new
-- pg_cron job: this instance has a 60-connection ceiling (20260905220100).

create or replace function public.rec_purge_orphans(p_limit integer default 5000)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_budget integer := greatest(1, least(coalesce(p_limit, 5000), 20000));
  v_watermark bigint;
  v_passes integer := 0;
  v_n integer;
  v_tags integer := 0;
  v_events integer := 0;
  v_exposures integer := 0;
  r record;
begin
  -- Roll up before deleting a single event: an event the metrics never saw would be lost.
  loop
    v_n := public.rec_rollup_metrics(20000);
    v_passes := v_passes + 1;
    exit when coalesce(v_n, 0) = 0 or v_passes >= 20;
  end loop;
  -- Without a watermark no event is deleted (id <= 0 matches nothing).
  select coalesce(last_event_id, 0) into v_watermark from public.recommendation_metrics_state where id;
  v_watermark := coalesce(v_watermark, 0);

  for r in
    select * from (values
      ('post', 'posts'),
      ('short', 'shorts'),
      ('story', 'turismo_posts'),
      ('profile', 'profiles'),
      ('specialist', 'business_profiles'),
      ('service', 'services'),
      ('community', 'community_groups'),
      ('job', 'talent_jobs'),
      ('accommodation', 'accommodations'),
      ('event', 'events'),
      ('blog', 'blog_posts'),
      ('help_request', 'community_help_requests')
    ) as m(kind, parent)
  loop
    execute format($q$
      with doomed as (
        select t.target_id
          from public.path_content_tags t
         where t.kind = $1
           and not exists (select 1 from public.%I p where p.id = t.target_id)
         limit $2)
      delete from public.path_content_tags t using doomed d
       where t.kind = $1 and t.target_id = d.target_id$q$, r.parent)
      using r.kind, v_budget;
    get diagnostics v_n = row_count;
    v_tags := v_tags + v_n;

    execute format($q$
      with doomed as (
        select e.id
          from public.path_signal_events e
         where e.entity_kind = $1
           and e.id <= $3
           and not exists (select 1 from public.%I p where p.id = e.entity_id)
         limit $2)
      delete from public.path_signal_events e using doomed d where e.id = d.id$q$, r.parent)
      using r.kind, v_budget, v_watermark;
    get diagnostics v_n = row_count;
    v_events := v_events + v_n;

    execute format($q$
      with doomed as (
        select x.user_id, x.entity_kind, x.entity_id
          from public.recommendation_exposures x
         where x.entity_kind = $1
           and not exists (select 1 from public.%I p where p.id = x.entity_id)
         limit $2)
      delete from public.recommendation_exposures x using doomed d
       where x.user_id = d.user_id and x.entity_kind = d.entity_kind and x.entity_id = d.entity_id$q$, r.parent)
      using r.kind, v_budget;
    get diagnostics v_n = row_count;
    v_exposures := v_exposures + v_n;
  end loop;

  return jsonb_build_object('tags', v_tags, 'events', v_events, 'exposures', v_exposures, 'watermark', v_watermark);
end;
$$;

revoke all on function public.rec_purge_orphans(integer) from public, anon, authenticated;

comment on function public.rec_purge_orphans(integer) is
  'Deletes path_content_tags, path_signal_events and recommendation_exposures rows whose entity no longer exists (every kind, up to p_limit rows per table and kind). Rolls the metrics up first and never deletes an event above the rollup watermark.';

-- ---------------------------------------------------------------------------
-- The nightly story sweep takes the rows it orphans, in the same run.
-- ---------------------------------------------------------------------------
create or replace function public.delete_expired_turism_post()
returns bigint
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_deleted bigint := 0;
begin
  delete from public.turismo_posts
  where expires_at is not null
    and expires_at <= now();

  get diagnostics v_deleted = row_count;

  -- Upload sessions cascade with their story. This only catches sessions whose story was
  -- already gone, plus the ones that never got one.
  delete from public.turismo_story_uploads
  where upload_expires_at < now() - interval '7 days';

  -- The stories just swept leave their tags, signals and exposures behind — and so does
  -- anything else deleted since yesterday. One bounded pass, same minute.
  perform public.rec_purge_orphans(20000);

  return v_deleted;
end;
$$;

revoke all on function public.delete_expired_turism_post() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The amortised maintenance hook (2% of ingestion calls) also purges, with a small budget,
-- so a job closed or a group deleted at noon does not wait for the night.
-- ---------------------------------------------------------------------------
create or replace function public.rec_prune_retention(p_limit integer default 500)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  lim jsonb;
  v_event_days integer;
  v_exposure_days integer;
  v_deleted integer := 0;
  v_budget integer := greatest(1, least(coalesce(p_limit, 500), 5000));
begin
  select limits into lim from public.recommendation_settings where id;
  if lim is null then return 0; end if;

  v_event_days    := greatest(7, coalesce((lim->>'event_retention_days')::integer, 120));
  v_exposure_days := greatest(1, coalesce((lim->>'exposure_retention_days')::integer, 45));

  -- Roll up BEFORE pruning. Deleting raw events that were never aggregated would lose
  -- them from the metrics permanently, and the watermark would skip straight past them.
  perform public.rec_rollup_metrics(5000);

  with doomed as (
    select id from public.path_signal_events
     where created_at < now() - make_interval(days => v_event_days)
     order by created_at
     limit v_budget
  )
  delete from public.path_signal_events e using doomed d where e.id = d.id;
  get diagnostics v_deleted = row_count;

  with doomed as (
    select user_id, entity_kind, entity_id from public.recommendation_exposures
     where last_seen_at < now() - make_interval(days => v_exposure_days)
     order by last_seen_at
     limit v_budget
  )
  delete from public.recommendation_exposures x using doomed d
   where x.user_id = d.user_id and x.entity_kind = d.entity_kind and x.entity_id = d.entity_id;

  delete from public.user_negative_feedback
   where expires_at is not null and expires_at < now();

  -- Rows whose entity is already gone do not wait for their age.
  perform public.rec_purge_orphans(v_budget);

  return v_deleted;
end;
$function$;

revoke all on function public.rec_prune_retention(integer) from public, anon, authenticated;

comment on function public.rec_prune_retention(integer) is
  'Bounded maintenance pass: advances the metrics rollup, prunes raw events, exposures and expired negative feedback by age, then purges rows whose entity no longer exists. Rollup runs first so pruning can never discard events the metrics never saw.';
