-- ════════════════════════════════════════════════════════════════════════════════════════
-- Feed: the database tells the edge what changed (pg_net → Worker /api/internal/db-event)
-- ════════════════════════════════════════════════════════════════════════════════════════
--
-- WHY. Posts and stories are written by the browser straight to PostgREST, so the Worker's
-- caches (a hydrated card for hours, a candidate pool for minutes) only learn of a change by
-- expiring. This trigger makes them learn at once: after a row of `posts` or `turismo_posts`
-- is inserted, deleted, or changed in a way that matters to the feed, one small signed HTTP
-- call goes to the Worker, which forgets the card, refreshes the pool (coalesced) and — for a
-- post that just became visible — fans it out to its followers' lists. Facebook's "fan-out on
-- write", database half. Worker half: worker/events/dbEvents.ts.
--
-- WHAT IS SENT. Ids and visibility only: {v, table, op, record{id, author/user, business,
-- status, created_at}, old_record{…}, at}. Never a content field. 300–600 bytes.
--
-- TRUST. pg_net has no identity, so each call is signed:
--   X-Himmih-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, t || '.' || body)>
-- where body is the exact jsonb text pg_net sends (it sends convert_to(body::text,'UTF8') —
-- the same text signed here). The Worker verifies the signature with the same secret, refuses
-- a timestamp more than five minutes away, and trusts nothing in the payload beyond uuids and a
-- closed set of tables/operations.
--
-- CONFIGURATION lives in Vault, never in this file, and the trigger is INERT until both exist:
--   select vault.create_secret('https://immitrip.com/api/internal/db-event', 'feed_webhook_url',
--                              'Where feed_notify_edge() posts change events');
--   select vault.create_secret('<64 random hex chars>', 'feed_webhook_secret',
--                              'HMAC key for feed change events; same value as the Worker secret DB_EVENT_SECRET');
--   wrangler secret put DB_EVENT_SECRET --config wrangler.worker.jsonc   (the same value)
-- Rotation: create the new Worker secret first (the Worker accepts one secret — so rotate by
-- setting the Worker, then updating the vault secret within the five-minute window), or
-- simply tolerate a few minutes of 401s: a missed event only means a slower cache.
--
-- COST. One row inserted into net.http_request_queue per qualifying change (pg_net's worker
-- sends asynchronously, in batches; the transaction itself does no network I/O). The
-- function never raises: a failed notification must never fail the write it describes.
--
-- ROLLBACK:
--   drop trigger if exists feed_notify_edge_ins_del on public.posts;
--   drop trigger if exists feed_notify_edge_upd on public.posts;
--   drop trigger if exists feed_notify_edge_ins_del on public.turismo_posts;
--   drop trigger if exists feed_notify_edge_upd on public.turismo_posts;
--   drop function if exists public.feed_notify_edge();
--   -- optional: delete from vault.secrets where name in ('feed_webhook_url', 'feed_webhook_secret');

create or replace function public.feed_notify_edge()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_url text;
  v_secret text;
  v_record jsonb;
  v_old jsonb;
  v_body jsonb;
  v_ts bigint;
  v_sig text;
begin
  -- Configuration from Vault (see the header). Absent or malformed: do nothing, silently.
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'feed_webhook_url' limit 1;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'feed_webhook_secret' limit 1;
  if v_url is null or v_url !~ '^https://[a-z0-9.-]+/api/internal/db-event$' or v_secret is null or char_length(v_secret) < 32 then
    return null;
  end if;

  -- Only what the edge needs. Never the content.
  if tg_table_name = 'posts' then
    if tg_op <> 'DELETE' then
      v_record := jsonb_build_object('id', new.id, 'author_id', new.author_id, 'business_id', new.business_id,
                                     'status', new.status, 'created_at', new.created_at);
    end if;
    if tg_op <> 'INSERT' then
      v_old := jsonb_build_object('id', old.id, 'author_id', old.author_id, 'business_id', old.business_id,
                                  'status', old.status, 'created_at', old.created_at);
    end if;
  elsif tg_table_name = 'turismo_posts' then
    if tg_op <> 'DELETE' then
      v_record := jsonb_build_object('id', new.id, 'user_id', new.user_id, 'status', new.status,
                                     'expires_at', new.expires_at, 'created_at', new.created_at);
    end if;
    if tg_op <> 'INSERT' then
      v_old := jsonb_build_object('id', old.id, 'user_id', old.user_id, 'status', old.status,
                                  'expires_at', old.expires_at, 'created_at', old.created_at);
    end if;
  else
    return null;
  end if;

  v_body := jsonb_build_object('v', 1, 'table', tg_table_name, 'op', tg_op,
                               'record', v_record, 'old_record', v_old, 'at', now());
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
  -- Never fail the write being described. The caches expire on their own.
  return null;
end;
$function$;

-- Trigger functions fire through the trigger mechanism, not through a caller's EXECUTE
-- privilege; nobody calls this directly, so nobody may.
revoke all on function public.feed_notify_edge() from public, anon, authenticated;

comment on function public.feed_notify_edge() is
  'AFTER trigger on posts / turismo_posts: posts a small signed change event (ids and status only) to the Worker through pg_net, so the feed caches refresh at once instead of by expiry. Inert until the vault secrets feed_webhook_url / feed_webhook_secret exist. Never raises.';

-- posts: every insert and delete; updates only when a feed-relevant column actually changed
-- (counters change constantly and are deliberately NOT in this list — see 20261007120000).
drop trigger if exists feed_notify_edge_ins_del on public.posts;
create trigger feed_notify_edge_ins_del
  after insert or delete on public.posts
  for each row execute function public.feed_notify_edge();

drop trigger if exists feed_notify_edge_upd on public.posts;
create trigger feed_notify_edge_upd
  after update of status, content, title, image_url, youtube_url, background_id, text_align,
                  vertical_align, hashtags, route_phrase, referenced_article_id, author_id, business_id
  on public.posts
  for each row
  when (old.status is distinct from new.status
     or old.content is distinct from new.content
     or old.title is distinct from new.title
     or old.image_url is distinct from new.image_url
     or old.youtube_url is distinct from new.youtube_url
     or old.background_id is distinct from new.background_id
     or old.text_align is distinct from new.text_align
     or old.vertical_align is distinct from new.vertical_align
     or old.hashtags is distinct from new.hashtags
     or old.route_phrase is distinct from new.route_phrase
     or old.referenced_article_id is distinct from new.referenced_article_id
     or old.author_id is distinct from new.author_id
     or old.business_id is distinct from new.business_id)
  execute function public.feed_notify_edge();

-- stories: the strip is drawn from the pool, so what matters is appearing, expiring and media.
drop trigger if exists feed_notify_edge_ins_del on public.turismo_posts;
create trigger feed_notify_edge_ins_del
  after insert or delete on public.turismo_posts
  for each row execute function public.feed_notify_edge();

drop trigger if exists feed_notify_edge_upd on public.turismo_posts;
create trigger feed_notify_edge_upd
  after update of status, expires_at, media_url, description, video_path, poster_path, user_id
  on public.turismo_posts
  for each row
  when (old.status is distinct from new.status
     or old.expires_at is distinct from new.expires_at
     or old.media_url is distinct from new.media_url
     or old.description is distinct from new.description
     or old.video_path is distinct from new.video_path
     or old.poster_path is distinct from new.poster_path
     or old.user_id is distinct from new.user_id)
  execute function public.feed_notify_edge();
