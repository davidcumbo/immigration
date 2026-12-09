-- Unread badge totals: bump himmih-unread-counters when a due unread notification is inserted.
-- Session pulse only announces when the boolean flips; a second comment while unread sent nothing,
-- and the client GET /api/session/unread-count kept answering 0 — so the bell never showed "1".
--
-- Same Vault URL/secret and HMAC as push_announce_notification / session_pulse_notify_edge.
-- ROLLBACK: drop trigger + function below.

create or replace function public.unread_counter_announce_notification()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'extensions', 'net', 'vault'
as $$
declare
  v_url text;
  v_secret text;
  v_body jsonb;
  v_ts bigint;
  v_sig text;
begin
  if tg_op is distinct from 'INSERT' then
    return null;
  end if;
  if new.user_id is null then
    return null;
  end if;
  -- Already read or not due yet: nothing for the badge.
  if new.is_read is true then
    return null;
  end if;
  if new.scheduled_for is not null and new.scheduled_for > now() then
    return null;
  end if;

  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'feed_webhook_url' limit 1;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'feed_webhook_secret' limit 1;
  if v_url is null or v_url !~ '^https://[a-z0-9.-]+/api/internal/db-event$' or v_secret is null or char_length(v_secret) < 32 then
    return null;
  end if;

  v_body := jsonb_build_object(
    'v', 1,
    'kind', 'unread_bump',
    'user_id', new.user_id,
    'channel', 'notifications',
    'delta', 1,
    'at', now()
  );
  v_ts := extract(epoch from clock_timestamp())::bigint;
  v_sig := encode(extensions.hmac(convert_to(v_ts::text || '.' || v_body::text, 'UTF8'),
                                  convert_to(v_secret, 'UTF8'), 'sha256'), 'hex');
  perform net.http_post(
    url := v_url,
    body := v_body,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'User-Agent', 'himmih-db-events/1',
      'X-Himmih-Signature', format('t=%s,v1=%s', v_ts, v_sig)
    ),
    timeout_milliseconds := 5000
  );
  return null;
exception when others then
  return null;
end;
$$;

revoke all on function public.unread_counter_announce_notification() from public, anon, authenticated;

comment on function public.unread_counter_announce_notification() is
  'AFTER INSERT on notifications: for a due unread row, posts kind unread_bump (user_id + notifications +1) to the Worker through pg_net so himmih-unread-counters rises. Ids only. Inert until feed_webhook_url / feed_webhook_secret exist. Never raises.';

drop trigger if exists unread_counter_announce_notification on public.notifications;
create trigger unread_counter_announce_notification
  after insert on public.notifications
  for each row execute function public.unread_counter_announce_notification();
