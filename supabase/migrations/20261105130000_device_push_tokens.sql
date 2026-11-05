-- Push notifications for the native app (docs/mobile-app.md).
--
-- WHAT. A member's phones register where they can be reached (device_push_tokens), through two
-- functions that run as the member; when a notification is written for a member who has a phone
-- registered, a trigger hands the notification's own title, text and screen, and that member's
-- devices, to the Worker over the database's signed event channel (the same vault secrets,
-- signature and route as the feed and session-pulse events: 20261007121000, 20261015141000).
-- The Worker sends through Firebase (worker/push/) and forgets a device Firebase reports gone,
-- through a third function that only the service role may call.
--
-- SAFETY. The table is fail-closed: RLS on, no policy, no grant — only these functions touch it.
-- A token is written only under the account that sent it (auth.uid()); at most ten devices per
-- member, the oldest-seen dropped; the announcement is inert until the vault secrets exist and
-- never fails the insert it describes. Scheduled notifications (scheduled_for in the future) are
-- not announced at insert: what delivers them later is what should announce them.
--
-- REHEARSE before applying: inside BEGIN … ROLLBACK, then the live-database suites (AGENTS.md).

create table if not exists public.device_push_tokens (
  token text primary key check (char_length(token) between 32 and 4096 and token ~ '^[A-Za-z0-9_:.-]+$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  app_version text not null default '' check (char_length(app_version) <= 32),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists device_push_tokens_user_seen_idx on public.device_push_tokens (user_id, last_seen_at desc);

alter table public.device_push_tokens enable row level security;
revoke all on table public.device_push_tokens from public, anon, authenticated;

comment on table public.device_push_tokens is
  'The native app''s push registrations (docs/mobile-app.md): one row per device token, the member it belongs to. Reached only through push_register_device / push_forget_device (as the member) and push_forget_token (service role).';

-- ── As the member ───────────────────────────────────────────────────────────────────────────

create or replace function public.push_register_device(p_token text, p_platform text, p_app_version text default '')
returns void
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
  if p_token is null or char_length(p_token) not between 32 and 4096 or p_token !~ '^[A-Za-z0-9_:.-]+$' then
    raise exception 'Invalid token' using errcode = '22023';
  end if;
  if p_platform is null or p_platform not in ('ios', 'android') then
    raise exception 'Invalid platform' using errcode = '22023';
  end if;

  insert into public.device_push_tokens as d (token, user_id, platform, app_version)
  values (p_token, v_uid, p_platform, left(coalesce(p_app_version, ''), 32))
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        app_version = excluded.app_version,
        last_seen_at = now();

  -- At most ten devices per member: the ones not seen for longest go.
  delete from public.device_push_tokens d
   where d.user_id = v_uid
     and d.token not in (
       select token from public.device_push_tokens
        where user_id = v_uid
        order by last_seen_at desc
        limit 10
     );
end;
$$;

revoke all on function public.push_register_device(text, text, text) from public, anon;
grant execute on function public.push_register_device(text, text, text) to authenticated;

create or replace function public.push_forget_device(p_token text)
returns void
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
  delete from public.device_push_tokens where token = p_token and user_id = v_uid;
end;
$$;

revoke all on function public.push_forget_device(text) from public, anon;
grant execute on function public.push_forget_device(text) to authenticated;

-- ── As the Worker (service role): a device Firebase reports gone ─────────────────────────────

create or replace function public.push_forget_token(p_token text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.device_push_tokens where token = p_token;
$$;

revoke all on function public.push_forget_token(text) from public, anon, authenticated;
grant execute on function public.push_forget_token(text) to service_role;

-- ── The announcement ────────────────────────────────────────────────────────────────────────

create or replace function public.push_announce_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
  v_tokens jsonb;
  v_body jsonb;
  v_ts bigint;
  v_sig text;
begin
  if new.user_id is null then
    return null;
  end if;
  -- Due later: whatever delivers it then is what should announce it.
  if new.scheduled_for is not null and new.scheduled_for > now() then
    return null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('token', t.token, 'platform', t.platform)), '[]'::jsonb)
    into v_tokens
    from (
      select token, platform
        from public.device_push_tokens
       where user_id = new.user_id
       order by last_seen_at desc
       limit 10
    ) t;
  if v_tokens = '[]'::jsonb then
    return null;
  end if;

  -- Configuration from Vault (shared with feed_notify_edge). Absent or malformed: do nothing.
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'feed_webhook_url' limit 1;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'feed_webhook_secret' limit 1;
  if v_url is null or v_url !~ '^https://[a-z0-9.-]+/api/internal/db-event$' or v_secret is null or char_length(v_secret) < 32 then
    return null;
  end if;

  v_body := jsonb_build_object(
    'v', 1,
    'kind', 'push',
    'notification_id', new.id,
    'user_id', new.user_id,
    'title', left(coalesce(new.title, ''), 120),
    'body', left(coalesce(new.content, ''), 500),
    'url', new.link_path,
    'tokens', v_tokens,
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
  -- Never fail the notification being written; the member still sees it in the app.
  return null;
end;
$$;

comment on function public.push_announce_notification() is
  'AFTER INSERT on notifications: for a member with a phone registered (device_push_tokens), posts the notification''s title, text, screen and that member''s devices to the Worker through pg_net, signed, so the phone is told (worker/events/pushEvents.ts). Inert until the vault secrets feed_webhook_url / feed_webhook_secret exist. Never raises.';

drop trigger if exists push_announce_notification on public.notifications;
create trigger push_announce_notification
  after insert on public.notifications
  for each row execute function public.push_announce_notification();
