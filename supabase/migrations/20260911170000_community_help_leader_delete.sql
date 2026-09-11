-- Leaders can permanently delete a Help Request (spam, fraud, duplicate,
-- whatever the community_help_leader.manage scope already authorizes them
-- to act on) — but the financial ledger is NEVER at risk from this: a
-- confirmed OR voided community_contributions row references the request
-- with ON DELETE RESTRICT, so Postgres itself refuses the delete outright
-- if any money ever touched this request, regardless of what this function
-- does. The explicit pre-check below exists only to turn that into a clear
-- authored message instead of a raw FK-violation error.
--
-- "Deleted, but the log stays on the requester's own profile": before the
-- row is gone, a full snapshot is written to community_audit_log (already
-- append-only, already the platform's audit trail — not a new table). A
-- second RPC, community_help_my_deleted_requests(), reads exactly the
-- caller's own snapshots back out for their /profile/community dashboard.

create or replace function public.community_help_delete(p_request_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_snapshot jsonb;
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

  if exists (select 1 from public.community_contributions c where c.help_request_id = p_request_id) then
    raise exception 'Este pedido tem contribuições associadas e não pode ser eliminado' using errcode = 'P0001';
  end if;

  perform public.community_rate_limit('help_request_delete', 100, 3600);

  v_snapshot := jsonb_build_object(
    'title', v_row.title, 'category', v_row.category, 'category_other', v_row.category_other,
    'currency', v_row.currency, 'target_amount', v_row.target_amount,
    'status', v_row.status, 'fulfillment_stage', v_row.fulfillment_stage,
    'created_at', v_row.created_at, 'reason', v_reason
  );

  -- Same distribution-surface cleanup community_help_sync_content_tag()
  -- does for an ineligible request, run inline here since the row is about
  -- to stop existing: the feed/story tags must not outlive the request.
  delete from public.path_content_tags where kind = 'help_request' and target_id = p_request_id;
  delete from public.path_content_tags t
   using public.turismo_posts tp
   where t.kind = 'story' and t.target_id = tp.id and tp.help_request_id = p_request_id;
  delete from public.turismo_posts where help_request_id = p_request_id;

  delete from public.community_help_requests where id = p_request_id;

  perform public.community_audit_write(
    'help_request_deleted', 'success', v_row.requester_id, 'help_request', p_request_id,
    v_scope.country_id, v_scope.city, null,
    v_snapshot, jsonb_build_object('deleted', true));

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.community_help_delete(uuid, text) from public;
grant execute on function public.community_help_delete(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Read-back: the requester's own deleted-request log, /profile/community.
-- SECURITY DEFINER, so it bypasses community_audit_log's normal (leader/
-- admin-only) read policy safely -- the WHERE clause is grounded in
-- auth.uid() itself, never a client-supplied id, so a caller can only ever
-- read their own snapshots.
-- ---------------------------------------------------------------------------

create or replace function public.community_help_my_deleted_requests()
returns table (
  id uuid, title text, category text, category_other text,
  currency text, target_amount numeric, status_at_deletion text,
  fulfillment_stage_at_deletion text, reason text, deleted_at timestamptz
)
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  return query
  select
    l.target_id,
    l.previous_state->>'title', l.previous_state->>'category', l.previous_state->>'category_other',
    l.previous_state->>'currency', (l.previous_state->>'target_amount')::numeric,
    l.previous_state->>'status', l.previous_state->>'fulfillment_stage',
    l.previous_state->>'reason', l.created_at
  from public.community_audit_log l
  where l.action = 'help_request_deleted' and l.target_user_id = auth.uid()
  order by l.created_at desc;
end;
$$;

revoke all on function public.community_help_my_deleted_requests() from public;
grant execute on function public.community_help_my_deleted_requests() to authenticated;
