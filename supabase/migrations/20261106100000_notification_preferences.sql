-- Notification preferences (Settings › Notificações): what a member wants pushed to their phone and
-- sent by e-mail. The list inside the app is never filtered — a preference decides only whether a
-- notification also LEAVES the platform: by push (push_announce_notification, 20261105130000) or by
-- e-mail (dispatch_pending_notification_emails, 20260806110000; the cron of 20260807150500).
--
-- WHAT. One row per member, written only through notification_preferences_set (as the member):
-- push on/off, e-mail on/off, and the categories muted on both channels. A notification's category
-- comes from its type (notification_category): coarse by design — the types are many and free-form
-- (booking_request, journey_docs, community_message, business_invitation, …) — and the same five
-- names the screen draws its switches with (notification_categories).
--
-- SAFETY. The table is fail-closed: RLS on, no policy, no grant. Reads come through
-- notification_preferences_get; a member with no row has every channel on. The e-mail dispatcher
-- marks a notification the member does not want as 'skip' (an existing status) and never sends it;
-- the push trigger returns before posting. Neither can fail the notification being written.
--
-- Idempotent. REHEARSE before applying: inside BEGIN … ROLLBACK, then the suites (AGENTS.md);
-- supabase/tests/notification_preferences.sql runs in CI on a disposable database.

-- ── The categories ──────────────────────────────────────────────────────────────────────────

create or replace function public.notification_categories()
returns text[]
language sql
immutable
parallel safe
as $$
  select array['bookings', 'journey', 'community', 'business', 'other']::text[]
$$;

comment on function public.notification_categories() is
  'The five categories a member can mute (Settings › Notificações), in the order the screen draws them. notification_category() maps a notification type to one of them.';

create or replace function public.notification_category(p_type text)
returns text
language sql
immutable
parallel safe
as $$
  -- The journey first: its reminders (journey_documents_reminder) are the journey's, not a booking's.
  select case
    when p_type ~ '(journey|document|panfilo|relocation|talent|application)' then 'journey'
    when p_type ~ '(booking|appointment|reminder|scheduling|session|mentoring)' then 'bookings'
    when p_type ~ '(community|help|group|event|companion|follow|message|story|comment|mention)' then 'community'
    when p_type ~ '(business|moderation|verification|market|invitation|service|menu|accommodation|order|review|ads)' then 'business'
    else 'other'
  end
$$;

comment on function public.notification_category(text) is
  'The category of a notification type, by the words in it: journey, bookings, community, business or other. Coarse on purpose; the first match wins.';

-- ── The table ───────────────────────────────────────────────────────────────────────────────

create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  push_enabled boolean not null default true,
  email_enabled boolean not null default true,
  muted_categories text[] not null default '{}'::text[]
    check (muted_categories <@ public.notification_categories() and coalesce(array_length(muted_categories, 1), 0) <= 5),
  updated_at timestamptz not null default now()
);

alter table public.notification_preferences enable row level security;
revoke all on table public.notification_preferences from public, anon, authenticated;

comment on table public.notification_preferences is
  'What a member wants pushed to their phone and sent by e-mail (Settings › Notificações). Reached only through notification_preferences_get / notification_preferences_set (as the member) and notification_wanted (the senders). No row means everything on.';

-- ── As the member ───────────────────────────────────────────────────────────────────────────

create or replace function public.notification_preferences_get()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select jsonb_build_object('push', np.push_enabled, 'email', np.email_enabled, 'muted', to_jsonb(np.muted_categories))
       from public.notification_preferences np
      where np.user_id = (select auth.uid())),
    jsonb_build_object('push', true, 'email', true, 'muted', '[]'::jsonb))
$$;

revoke all on function public.notification_preferences_get() from public, anon;
grant execute on function public.notification_preferences_get() to authenticated;

comment on function public.notification_preferences_get() is
  'The signed-in member''s notification preferences: {push, email, muted}. Everything on when no row exists.';

create or replace function public.notification_preferences_set(p_push boolean, p_email boolean, p_muted text[] default '{}'::text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_muted text[];
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  -- Only the categories that exist, once each, in their order: the row never holds a name the
  -- screen would not draw.
  select coalesce(array_agg(c order by c), '{}'::text[])
    into v_muted
    from (select distinct c from unnest(coalesce(p_muted, '{}'::text[])) as c) as known
   where c = any (public.notification_categories());

  insert into public.notification_preferences as np (user_id, push_enabled, email_enabled, muted_categories, updated_at)
  values (v_uid, coalesce(p_push, true), coalesce(p_email, true), v_muted, now())
  on conflict (user_id) do update
    set push_enabled = excluded.push_enabled,
        email_enabled = excluded.email_enabled,
        muted_categories = excluded.muted_categories,
        updated_at = now();
  return public.notification_preferences_get();
end;
$$;

revoke all on function public.notification_preferences_set(boolean, boolean, text[]) from public, anon;
grant execute on function public.notification_preferences_set(boolean, boolean, text[]) to authenticated;

comment on function public.notification_preferences_set(boolean, boolean, text[]) is
  'Writes the signed-in member''s notification preferences (push, e-mail, muted categories; unknown categories dropped) and answers the row as notification_preferences_get does.';

-- ── For the senders ─────────────────────────────────────────────────────────────────────────

create or replace function public.notification_wanted(p_user uuid, p_type text, p_channel text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select (case p_channel when 'push' then np.push_enabled when 'email' then np.email_enabled else true end)
            and not (public.notification_category(coalesce(p_type, '')) = any (np.muted_categories))
       from public.notification_preferences np
      where np.user_id = p_user),
    true)
$$;

revoke all on function public.notification_wanted(uuid, text, text) from public, anon, authenticated;

comment on function public.notification_wanted(uuid, text, text) is
  'Whether a notification of this type should leave the platform for this member by this channel (''push'' or ''email''): the channel on and the category not muted. True when the member has no row. For the senders only.';

-- ── Push: the announcement (20261105130000), now asking first ───────────────────────────────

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
  -- The member asked for no push, or muted this category: it stays in the app.
  if not public.notification_wanted(new.user_id, new.type, 'push') then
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
  'AFTER INSERT on notifications: for a member who wants push for this category (notification_wanted) and has a phone registered (device_push_tokens), posts the notification''s title, text, screen and that member''s devices to the Worker through pg_net, signed, so the phone is told (worker/events/pushEvents.ts). Inert until the vault secrets feed_webhook_url / feed_webhook_secret exist. Never raises.';

drop trigger if exists push_announce_notification on public.notifications;
create trigger push_announce_notification
  after insert on public.notifications
  for each row execute function public.push_announce_notification();

-- ── E-mail: the dispatcher (20260806110000), now asking first ───────────────────────────────

create or replace function public.dispatch_pending_notification_emails()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v record;
begin
  for v in
    select id, user_id, type
      from public.notifications
     where email_status = 'pending'
       and (scheduled_for is null or scheduled_for <= now())
     order by created_at
     limit 50
  loop
    if public.notification_wanted(v.user_id, v.type, 'email') then
      perform public.dispatch_notification_email(v.id);
    else
      -- The member asked for no e-mail (or muted this category): it stays in the app, nothing is sent.
      update public.notifications set email_status = 'skip' where id = v.id and email_status = 'pending';
    end if;
  end loop;
end;
$function$;

revoke execute on function public.dispatch_pending_notification_emails() from public, anon, authenticated;

comment on function public.dispatch_pending_notification_emails() is
  'The e-mail cron''s batch (every five minutes): the pending, due notifications, each sent through dispatch_notification_email when the member wants e-mail for its category (notification_wanted), marked ''skip'' otherwise.';
