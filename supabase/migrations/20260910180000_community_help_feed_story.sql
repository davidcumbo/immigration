-- Community Help -- Feed/Story integration.
--
-- Integrates approved Help Requests as a supported entity kind in the
-- EXISTING recommendation infrastructure (path_content_tags / rec_recommend /
-- recommendation_exposures), instead of building a parallel distribution
-- system. The existing algorithm decides eligibility/ranking/fatigue exactly
-- as it does for every other surface; this migration only makes Help
-- Requests a valid citizen of that graph.
--
-- Eligibility is enforced twice, independently: (1) the tag row is only ever
-- present while status IN ('active','goal_reached') -- kept in sync by
-- community_help_sync_content_tag(), called from every state-transition RPC;
-- (2) rec_surface_help_requests() re-checks status live at read time too, so
-- even a hypothetically stale tag can never surface an ineligible request.

alter table public.path_content_tags drop constraint path_content_tags_kind_check;
alter table public.path_content_tags add constraint path_content_tags_kind_check
  check (kind = any (array['post','short','story','profile','specialist','service','community','job','accommodation','event','blog','help_request']));

alter table public.path_signal_events drop constraint path_signal_events_entity_kind_check;
alter table public.path_signal_events add constraint path_signal_events_entity_kind_check
  check (entity_kind is null or entity_kind = any (array['post','short','story','profile','specialist','service','community','job','accommodation','event','blog','help_request']));

alter table public.recommendation_exposures drop constraint recommendation_exposures_entity_kind_check;
alter table public.recommendation_exposures add constraint recommendation_exposures_entity_kind_check
  check (entity_kind = any (array['post','short','story','profile','specialist','service','community','job','accommodation','event','blog','help_request']));

-- ---------------------------------------------------------------------------
-- Keeps the content-graph tag in sync with a request's current eligibility.
-- Never directly callable -- invoked internally by the state-transition RPCs.
-- ---------------------------------------------------------------------------

create or replace function public.community_help_sync_content_tag(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
begin
  select * into v_row from public.community_help_requests where id = p_request_id;
  if not found then
    return;
  end if;

  if v_row.status in ('active', 'goal_reached') then
    select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);
    insert into public.path_content_tags (
      kind, target_id, topics, intent_types, country_id, city, author_id, classifier_version, classified_at
    ) values (
      'help_request', p_request_id, '{}', '{}', v_scope.country_id, v_scope.city, v_row.requester_id, 1, now()
    )
    on conflict (kind, target_id) do update set
      country_id = excluded.country_id, city = excluded.city, classified_at = now();
  else
    delete from public.path_content_tags where kind = 'help_request' and target_id = p_request_id;
  end if;
exception when others then
  -- Distribution graph maintenance must never block the underlying state
  -- transition (approval/suspension/etc) that a leader or member is relying on.
  null;
end;
$$;

revoke all on function public.community_help_sync_content_tag(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Wire the sync call into every RPC that changes eligibility.
-- ---------------------------------------------------------------------------

create or replace function public.community_help_review(p_request_id uuid, p_decision text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if v_decision not in ('approve', 'reject') then
    raise exception 'Decisão inválida' using errcode = '22023';
  end if;
  if v_decision = 'reject' and v_note is null then
    raise exception 'Indique o motivo da rejeição' using errcode = '22023';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id for update;
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);

  if not public.community_can('community.help.manage', v_scope.country_id, v_scope.city, null) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_row.requester_id, 'help_request', p_request_id,
      v_scope.country_id, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform public.community_rate_limit('help_request_review', 200, 3600);

  if v_row.status <> 'pending_review' then
    raise exception 'Este pedido já foi decidido' using errcode = 'P0001';
  end if;

  if v_decision = 'reject' then
    update public.community_help_requests
       set status = 'rejected', rejection_reason = v_note, reviewed_by = auth.uid(), reviewed_at = now()
     where id = p_request_id;

    perform public.community_audit_write(
      'help_request_rejected', 'success', v_row.requester_id, 'help_request', p_request_id,
      v_scope.country_id, v_scope.city, null,
      jsonb_build_object('status', 'pending_review'), jsonb_build_object('status', 'rejected', 'reason', v_note));

    perform public.community_help_notify_user(
      v_row.requester_id, 'community_help_rejected', 'Pedido de ajuda rejeitado', v_row.title,
      '/community?help=' || p_request_id::text, 'help_reviewed:' || p_request_id::text);

    return jsonb_build_object('ok', true, 'status', 'rejected');
  end if;

  update public.community_help_requests
     set status = 'active', leader_note = v_note, reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_request_id;

  perform public.community_help_sync_content_tag(p_request_id);

  perform public.community_audit_write(
    'help_request_approved', 'success', v_row.requester_id, 'help_request', p_request_id,
    v_scope.country_id, v_scope.city, null,
    jsonb_build_object('status', 'pending_review'), jsonb_build_object('status', 'active'));

  perform public.community_help_notify_user(
    v_row.requester_id, 'community_help_approved', 'Pedido de ajuda aprovado', v_row.title,
    '/community?help=' || p_request_id::text, 'help_reviewed:' || p_request_id::text);

  return jsonb_build_object('ok', true, 'status', 'active');
end;
$$;

create or replace function public.community_help_suspend(p_request_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'Indique o motivo da suspensão' using errcode = '22023';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id for update;
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);
  if not public.community_can('community.help.manage', v_scope.country_id, v_scope.city, null) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_row.requester_id, 'help_request', p_request_id,
      v_scope.country_id, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform public.community_rate_limit('help_request_suspend', 200, 3600);

  if v_row.status not in ('active', 'goal_reached') then
    raise exception 'Este pedido não pode ser suspenso no estado atual' using errcode = 'P0001';
  end if;

  update public.community_help_requests set status = 'suspended', suspension_reason = v_reason where id = p_request_id;

  perform public.community_help_sync_content_tag(p_request_id);

  perform public.community_audit_write(
    'help_request_suspended', 'success', v_row.requester_id, 'help_request', p_request_id,
    v_scope.country_id, v_scope.city, null,
    jsonb_build_object('status', v_row.status), jsonb_build_object('status', 'suspended', 'reason', v_reason));

  perform public.community_help_notify_user(
    v_row.requester_id, 'community_help_suspended', 'Pedido de ajuda suspenso', v_row.title,
    '/community?help=' || p_request_id::text, 'help_suspended:' || p_request_id::text || ':' || now()::text);

  return jsonb_build_object('ok', true, 'status', 'suspended');
end;
$$;

create or replace function public.community_help_restore(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
  v_total numeric(14,2);
  v_new_status text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id for update;
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);
  if not public.community_can('community.help.manage', v_scope.country_id, v_scope.city, null) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_row.requester_id, 'help_request', p_request_id,
      v_scope.country_id, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if v_row.status <> 'suspended' then
    raise exception 'Este pedido não está suspenso' using errcode = 'P0001';
  end if;

  select coalesce(sum(amount), 0) into v_total from public.community_contributions
   where help_request_id = p_request_id and status = 'confirmed';
  v_new_status := case when v_total >= v_row.target_amount then 'goal_reached' else 'active' end;

  update public.community_help_requests
     set status = v_new_status, suspension_reason = null
   where id = p_request_id;

  perform public.community_help_sync_content_tag(p_request_id);

  perform public.community_audit_write(
    'help_request_restored', 'success', v_row.requester_id, 'help_request', p_request_id,
    v_scope.country_id, v_scope.city, null,
    jsonb_build_object('status', 'suspended'), jsonb_build_object('status', v_new_status));

  perform public.community_help_notify_user(
    v_row.requester_id, 'community_help_restored', 'Pedido de ajuda reativado', v_row.title,
    '/community?help=' || p_request_id::text, 'help_restored:' || p_request_id::text || ':' || now()::text);

  return jsonb_build_object('ok', true, 'status', v_new_status);
end;
$$;

create or replace function public.community_help_cancel(p_request_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
  v_is_owner boolean;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id for update;
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  v_is_owner := v_row.requester_id = auth.uid();
  select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);

  if not v_is_owner and not public.community_can('community.help.manage', v_scope.country_id, v_scope.city, null) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_row.requester_id, 'help_request', p_request_id,
      v_scope.country_id, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if v_row.status not in ('draft', 'pending_review', 'active') then
    raise exception 'Este pedido não pode ser cancelado no estado atual' using errcode = 'P0001';
  end if;

  update public.community_help_requests
     set status = 'cancelled', closed_at = now(),
         suspension_reason = coalesce(nullif(btrim(coalesce(p_reason, '')), ''), suspension_reason)
   where id = p_request_id;

  perform public.community_help_sync_content_tag(p_request_id);

  perform public.community_audit_write(
    'help_request_cancelled', 'success', v_row.requester_id, 'help_request', p_request_id,
    v_scope.country_id, v_scope.city, null,
    jsonb_build_object('status', v_row.status), jsonb_build_object('status', 'cancelled'));

  if not v_is_owner then
    perform public.community_help_notify_user(
      v_row.requester_id, 'community_help_cancelled', 'Pedido de ajuda cancelado', v_row.title,
      '/community?help=' || p_request_id::text, 'help_cancelled:' || p_request_id::text);
  end if;

  return jsonb_build_object('ok', true, 'status', 'cancelled');
end;
$$;

create or replace function public.community_help_close(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
  v_is_owner boolean;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id for update;
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  v_is_owner := v_row.requester_id = auth.uid();
  select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);

  if not v_is_owner and not public.community_can('community.help.manage', v_scope.country_id, v_scope.city, null) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_row.requester_id, 'help_request', p_request_id,
      v_scope.country_id, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if v_row.status not in ('active', 'goal_reached') then
    raise exception 'Este pedido não pode ser encerrado no estado atual' using errcode = 'P0001';
  end if;

  update public.community_help_requests set status = 'closed', closed_at = now() where id = p_request_id;

  perform public.community_help_sync_content_tag(p_request_id);

  perform public.community_audit_write(
    'help_request_closed', 'success', v_row.requester_id, 'help_request', p_request_id,
    v_scope.country_id, v_scope.city, null,
    jsonb_build_object('status', v_row.status), jsonb_build_object('status', 'closed'));

  return jsonb_build_object('ok', true, 'status', 'closed');
end;
$$;

-- ---------------------------------------------------------------------------
-- Feed/Story ranking surface -- same shape as rec_surface_communities (peer/
-- country scoring, exposure fatigue, block-list enforcement, personalization
-- toggle), applied to eligible (active/goal_reached) Help Requests. Only ever
-- selects public-safe columns -- never leader_note/rejection_reason/etc.
-- ---------------------------------------------------------------------------

create or replace function public.rec_surface_help_requests(p_limit integer default 12, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_uid uuid := (select auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(coalesce(p_limit, 12), 50));
  v_offset integer := greatest(0, least(coalesce(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer;
  v_personalized boolean; v_items jsonb;
  v_fatigued uuid[];
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select * into s from public.recommendation_settings where id;
  p := public.rec_viewer_profile(v_uid);
  w := coalesce(s.weights->'help_requests', '{}'::jsonb);
  lim := coalesce(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(coalesce((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := coalesce((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := coalesce((lim->>'fatigue_cooldown_hours')::integer, 72);
  v_personalized := coalesce((p->>'personalized')::boolean, false)
                    and coalesce((s.surfaces->>'help_requests')::boolean, true);

  select coalesce(array_agg(x.entity_id), '{}'::uuid[]) into v_fatigued
    from public.recommendation_exposures x
   where x.user_id = v_uid and x.entity_kind = 'help_request' and x.engagements = 0
     and x.impressions >= v_fatigue
     and x.last_seen_at > now() - make_interval(hours => v_cooldown);

  with candidates as (
    select r.id, r.title, r.category, r.description, r.currency, r.target_amount,
           r.requester_id, t.country_id, t.city,
           coalesce(cc.gross, 0) as confirmed_gross, coalesce(cc.contributors, 0) as contributor_count,
           r.reviewed_at, r.created_at
      from public.community_help_requests r
      join public.path_content_tags t on t.kind = 'help_request' and t.target_id = r.id
      left join lateral (
        select coalesce(sum(cc2.amount), 0) as gross, count(*) as contributors
          from public.community_contributions cc2
         where cc2.help_request_id = r.id and cc2.status = 'confirmed'
      ) cc on true
     where r.status in ('active', 'goal_reached')
     order by r.reviewed_at desc nulls last, r.created_at desc
     limit v_pool
  ),
  scored as (
    select c.*,
      (case when v_personalized then
          public.paths_knob(w, 'w_country', 4.0, 0, 20)
          * coalesce((p->'country'->>c.country_id::text)::numeric, 0)
        else 0 end)
      + public.paths_knob(w, 'w_progress', 2.0, 0, 20)
        * least(1.0, c.confirmed_gross::numeric / greatest(1, c.target_amount))
      + public.paths_knob(w, 'w_recency', 1.5, 0, 20)
        * greatest(0, 1 - extract(epoch from (now() - coalesce(c.reviewed_at, c.created_at))) / (86400 * 14))
      as score
      from candidates c
     where not public.rec_blocked(p, v_uid, c.id, c.requester_id, c.country_id, '{}')
       and c.id <> all (v_fatigued)
  )
  select coalesce(jsonb_agg(q.obj order by q.score desc, q.created_at desc), '[]'::jsonb)
    into v_items
    from (
      select jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', public.rec_reason(p, 'help_request', '{}', r.country_id, r.requester_id, null, false, not v_personalized),
               'display', jsonb_build_object(
                 'title', r.title, 'category', r.category, 'description', left(coalesce(r.description, ''), 160),
                 'currency', r.currency, 'targetAmount', r.target_amount,
                 'confirmedGross', r.confirmed_gross, 'contributorCount', r.contributor_count,
                 'progressPct', round(least(100, r.confirmed_gross::numeric / greatest(1, r.target_amount) * 100), 2))
             ) as obj, r.score, r.created_at
        from scored r
       order by r.score desc, r.created_at desc
       offset v_offset limit v_limit
    ) q;

  return jsonb_build_object('surface', 'help_requests', 'personalized', v_personalized, 'items', v_items);
end;
$$;

revoke execute on function public.rec_surface_help_requests(integer, integer) from public;
grant execute on function public.rec_surface_help_requests(integer, integer) to authenticated;

create or replace function public.rec_recommend(p_surface text, p_limit integer default 12, p_offset integer default 0)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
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

  if v_kind is not null and v_kind not in ('post', 'short') then
    perform public.rec_classify_pending(v_kind, 3);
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
$$;

-- Backfill: tag any help request that is already active/goal_reached (there
-- should be none yet in production, but this keeps the migration idempotent
-- and correct if ever re-run against a database with existing data).
do $$
declare r record;
begin
  for r in select id from public.community_help_requests where status in ('active', 'goal_reached') loop
    perform public.community_help_sync_content_tag(r.id);
  end loop;
end $$;
