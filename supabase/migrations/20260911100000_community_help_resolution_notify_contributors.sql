-- When a leader confirms a resolution claim (fulfillment_stage -> 'resolved'),
-- every distinct confirmed contributor to that request gets notified. Reuses
-- community_help_notify_user() exactly as every other Community Help
-- notification does; its dedupe_key + notifications.dedupe_key unique index
-- make this idempotent by construction -- confirming twice (impossible per
-- the pending_confirmation guard, but defence in depth regardless) or a
-- client retry can never send the same person the same notification twice.
--
-- Only fires on 'approve'. A 'reject' sends the request back to 'resolving'
-- for the requester to keep working -- nothing to tell a contributor yet.

create or replace function public.community_help_confirm_resolution(p_request_id uuid, p_decision text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_contributor record;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if v_decision not in ('approve', 'reject') then
    raise exception 'Decisão inválida' using errcode = '22023';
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

  if v_row.fulfillment_stage <> 'pending_confirmation' then
    raise exception 'Este pedido não aguarda confirmação de resolução' using errcode = 'P0001';
  end if;

  perform public.community_rate_limit('help_stage_confirm', 200, 3600);

  update public.community_help_requests
     set fulfillment_stage = case when v_decision = 'approve' then 'resolved' else 'resolving' end,
         fulfillment_stage_updated_at = now()
   where id = p_request_id;

  perform public.community_audit_write(
    'help_request_resolution_' || case when v_decision = 'approve' then 'confirmed' else 'rejected' end,
    'success', v_row.requester_id, 'help_request', p_request_id, v_scope.country_id, v_scope.city, null,
    jsonb_build_object('fulfillment_stage', 'pending_confirmation'),
    jsonb_build_object('fulfillment_stage', case when v_decision = 'approve' then 'resolved' else 'resolving' end));

  if v_decision = 'approve' then
    for v_contributor in
      select distinct c.user_id
        from public.community_contributions c
       where c.help_request_id = p_request_id and c.status = 'confirmed'
    loop
      perform public.community_help_notify_user(
        v_contributor.user_id, 'community_help_resolved',
        'Pedido resolvido',
        'O problema de "' || v_row.title || '" que você contribuiu finalmente já foi resolvido, muito obrigado!',
        '/ajuda-comunidade/' || p_request_id::text,
        'help_resolved:' || p_request_id::text || ':' || v_contributor.user_id::text);
    end loop;
  end if;

  return jsonb_build_object(
    'ok', true,
    'fulfillment_stage', case when v_decision = 'approve' then 'resolved' else 'resolving' end);
end;
$$;
