-- The Worker's refund of a failed AI call, after 20261107150000_security_emergency_lockdown closed
-- refund_ai_usage() to clients.
--
-- The Worker charges a usage before it calls the model (consume_ai_usage) and hands it back when the
-- call fails upstream. It called refund_ai_usage() with the member's own token, which is why that
-- function had to be executable by members — and why any member could refund any of their own
-- successful usages. This function takes the Worker's proof instead: an HMAC over the event id and
-- the time, computed with the Vault copy of AI_REVIEW_SIGNING_KEY (the key the document reviews and
-- the assessments already use, worker/ai/refundSignature.ts), accepted for five minutes. The member's
-- token still names the member: only that member's event is refunded, at most once, and only within
-- an hour of the charge — a refund is the immediate consequence of a failed call, never a later claim.
--
-- ROLLBACK: drop function if exists public.refund_ai_usage_signed(uuid, text, bigint, text);

set local lock_timeout = '5s';

create or replace function public.refund_ai_usage_signed(
  p_usage_event_id uuid,
  p_reason text,
  p_issued_at_ms bigint,
  p_signature text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_key text;
  v_expected text;
  v_created_at timestamptz;
begin
  if v_uid is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  if p_usage_event_id is null or p_signature is null or p_signature !~ '^[0-9a-f]{64}$' then
    raise exception 'Pedido inválido.' using errcode = '22023';
  end if;
  if p_issued_at_ms is null or p_issued_at_ms < v_now_ms - 300000 or p_issued_at_ms > v_now_ms + 60000 then
    raise exception 'Pedido expirado.' using errcode = '22023';
  end if;

  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'journey_ai_review_signing_key' limit 1;
  if v_key is null or char_length(v_key) < 32 then
    raise exception 'Assinatura não configurada.' using errcode = '55000';
  end if;
  v_expected := encode(extensions.hmac(
    convert_to(concat_ws('|', 'himmih-ai-refund-v1', lower(p_usage_event_id::text), p_issued_at_ms::text), 'UTF8'),
    convert_to(v_key, 'UTF8'), 'sha256'), 'hex');
  if v_expected <> p_signature then
    raise exception 'Assinatura inválida.' using errcode = '42501';
  end if;

  -- The event must be this member's, charged within the last hour and not yet refunded. The row is
  -- locked here and again inside refund_ai_usage(), so two concurrent refunds cannot both pass.
  select e.created_at into v_created_at
  from public.ai_usage_events e
  where e.id = p_usage_event_id and e.user_id = v_uid and e.refunded_at is null
  for update;
  if not found then
    raise exception 'Registo de uso não encontrado.' using errcode = 'P0002';
  end if;
  if v_created_at < now() - interval '1 hour' then
    raise exception 'Registo de uso demasiado antigo para devolução.' using errcode = 'P0001';
  end if;

  -- Runs as the function owner, which keeps EXECUTE on refund_ai_usage(); clients do not.
  return public.refund_ai_usage(p_usage_event_id, left(coalesce(p_reason, 'Falha na chamada de IA'), 200));
end;
$function$;

revoke all on function public.refund_ai_usage_signed(uuid, text, bigint, text) from public, anon;
grant execute on function public.refund_ai_usage_signed(uuid, text, bigint, text) to authenticated;

do $check$
begin
  if has_function_privilege('authenticated', 'public.refund_ai_usage(uuid,text)', 'execute')
     or has_function_privilege('anon', 'public.refund_ai_usage_signed(uuid,text,bigint,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.refund_ai_usage_signed(uuid,text,bigint,text)', 'execute') then
    raise exception 'refund: grants are not as intended';
  end if;
end
$check$;
