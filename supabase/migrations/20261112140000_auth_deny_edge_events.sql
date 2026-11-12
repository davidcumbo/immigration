-- Auth denylist edge events: when profiles.is_banned / status flips to banned (or back),
-- tell the Worker so AUTH_REMOTE_CHECK=local can refuse JWTs within seconds without GoTrue.
-- Same HMAC + vault secrets as feed / session_pulse (feed_webhook_url / feed_webhook_secret).

create or replace function public.auth_deny_notify_edge()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, vault, net
as $function$
declare
  v_url text;
  v_secret text;
  v_deny uuid[] := '{}';
  v_clear uuid[] := '{}';
  v_body jsonb;
  v_ts bigint;
  v_sig text;
  r record;
begin
  if tg_op = 'UPDATE' then
    for r in
      select n.id,
             coalesce(n.is_banned, false) or coalesce(n.status, '') = 'banned' as denied_now,
             coalesce(o.is_banned, false) or coalesce(o.status, '') = 'banned' as denied_before
        from new_table n
        join old_table o on o.id = n.id
       where (coalesce(n.is_banned, false) or coalesce(n.status, '') = 'banned')
          is distinct from
             (coalesce(o.is_banned, false) or coalesce(o.status, '') = 'banned')
      limit 100
    loop
      if r.denied_now and not r.denied_before then
        v_deny := v_deny || r.id;
      elsif r.denied_before and not r.denied_now then
        v_clear := v_clear || r.id;
      end if;
    end loop;
  end if;

  if cardinality(v_deny) = 0 and cardinality(v_clear) = 0 then
    return null;
  end if;

  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'feed_webhook_url' limit 1;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'feed_webhook_secret' limit 1;
  if v_url is null or v_url !~ '^https://[a-z0-9.-]+/api/internal/db-event$' or v_secret is null or char_length(v_secret) < 32 then
    return null;
  end if;

  v_body := jsonb_build_object(
    'v', 1,
    'kind', 'auth_deny',
    'deny', to_jsonb(v_deny),
    'clear', to_jsonb(v_clear),
    'at', now()
  );
  v_ts := extract(epoch from clock_timestamp())::bigint;
  v_sig := encode(
    extensions.hmac(
      convert_to(v_ts::text || '.' || v_body::text, 'UTF8'),
      convert_to(v_secret, 'UTF8'),
      'sha256'
    ),
    'hex'
  );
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
$function$;

revoke all on function public.auth_deny_notify_edge() from public, anon, authenticated;

comment on function public.auth_deny_notify_edge() is
  'AFTER UPDATE on profiles: when is_banned/status ban flips, posts kind=auth_deny to the Worker (pg_net, HMAC) so the edge denylist KV refuses JWTs under AUTH_REMOTE_CHECK=local. Inert without vault feed_webhook_* secrets. Never raises.';

drop trigger if exists auth_deny_notify_edge_upd on public.profiles;
create trigger auth_deny_notify_edge_upd
  after update on public.profiles
  referencing old table as old_table new table as new_table
  for each statement
  execute function public.auth_deny_notify_edge();
