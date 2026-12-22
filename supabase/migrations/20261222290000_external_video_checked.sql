-- A watch URL may be stored only after the Worker has confirmed the video exists.
-- The check is recorded for the signed-in member, with the Worker's HMAC, and consumed
-- by the post insert. A member token alone cannot record the check.

create table if not exists public.external_video_checks (
  user_id uuid not null references public.profiles(id) on delete cascade,
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  checked_at timestamptz not null default now(),
  primary key (user_id, video_id)
);

alter table public.external_video_checks enable row level security;

drop policy if exists external_video_checks_select_own on public.external_video_checks;
create policy external_video_checks_select_own on public.external_video_checks
  for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists external_video_checks_delete_own on public.external_video_checks;
create policy external_video_checks_delete_own on public.external_video_checks
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.external_video_checks from public, anon, authenticated;
grant select, delete on table public.external_video_checks to authenticated;

create or replace function public.trust_record_external_video_check(
  p_video_id text,
  p_issued_at_ms bigint,
  p_signature text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_id text := nullif(btrim(coalesce(p_video_id, '')), '');
  v_now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_key text;
  v_expected text;
begin
  if v_uid is null then
    raise sqlstate 'PGRST' using
      message = '{"code":"401","message":"Sign in required.","hint":"auth_required"}',
      detail  = '{"status":401,"headers":{}}';
  end if;
  if v_id is null or v_id !~ '^[A-Za-z0-9_-]{11}$' then
    raise sqlstate 'PGRST' using
      message = '{"code":"422","message":"Invalid video id.","hint":"external_video_id"}',
      detail  = '{"status":422,"headers":{}}';
  end if;
  if p_signature is null or p_signature !~ '^[0-9a-f]{64}$' then
    raise sqlstate 'PGRST' using
      message = '{"code":"422","message":"Invalid video check.","hint":"external_video_signature"}',
      detail  = '{"status":422,"headers":{}}';
  end if;
  if p_issued_at_ms is null or p_issued_at_ms < v_now_ms - 300000 or p_issued_at_ms > v_now_ms + 60000 then
    raise sqlstate 'PGRST' using
      message = '{"code":"422","message":"Video check expired.","hint":"external_video_expired"}',
      detail  = '{"status":422,"headers":{}}';
  end if;

  select decrypted_secret into v_key
    from vault.decrypted_secrets
   where name = 'journey_ai_review_signing_key'
   limit 1;
  if v_key is null or char_length(v_key) < 32 then
    raise sqlstate 'PGRST' using
      message = '{"code":"503","message":"Video check is not configured.","hint":"external_video_unconfigured"}',
      detail  = '{"status":503,"headers":{}}';
  end if;

  v_expected := encode(extensions.hmac(
    convert_to(concat_ws('|', 'himmih-external-video-v1', lower(v_uid::text), v_id, p_issued_at_ms::text), 'UTF8'),
    convert_to(v_key, 'UTF8'),
    'sha256'
  ), 'hex');
  if v_expected <> p_signature then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Video check was not confirmed.","hint":"external_video_signature"}',
      detail  = '{"status":403,"headers":{}}';
  end if;

  insert into public.external_video_checks (user_id, video_id, checked_at)
  values (v_uid, v_id, now())
  on conflict (user_id, video_id) do update
    set checked_at = excluded.checked_at;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.trust_record_external_video_check(text, bigint, text) from public, anon;
grant execute on function public.trust_record_external_video_check(text, bigint, text) to authenticated;

create or replace function public.enforce_external_video_post()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_url text := nullif(btrim(coalesce(new.youtube_url, '')), '');
  v_video text;
  v_checked timestamptz;
begin
  if v_url is null then
    return new;
  end if;

  -- New writes store the watch URL. Older rows may still hold an embed snippet;
  -- a title edit must not fail those rows.
  if tg_op = 'INSERT' or new.youtube_url is distinct from old.youtube_url then
    if v_url !~ '^https://www\.youtube\.com/watch\?v=[A-Za-z0-9_-]{11}$' then
      raise sqlstate 'PGRST' using
        message = '{"code":"422","message":"Store only the external video watch link.","hint":"external_video_url"}',
        detail  = '{"status":422,"headers":{}}';
    end if;

    v_video := substring(v_url from 'v=([A-Za-z0-9_-]{11})$');
    select c.checked_at into v_checked
      from public.external_video_checks c
     where c.user_id = new.author_id
       and c.video_id = v_video;
    if v_checked is null or v_checked < now() - interval '15 minutes' then
      raise sqlstate 'PGRST' using
        message = '{"code":"422","message":"That video is missing or private.","hint":"external_video_unchecked"}',
        detail  = '{"status":422,"headers":{}}';
    end if;
    delete from public.external_video_checks
     where user_id = new.author_id
       and video_id = v_video;
  end if;

  if public.external_video_claim(new.title) or public.external_video_claim(new.content) then
    raise sqlstate 'PGRST' using
      message = '{"code":"422","message":"A video post cannot promise a guaranteed visa or job.","hint":"external_video_claim"}',
      detail  = '{"status":422,"headers":{}}';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_external_video_post on public.posts;
create trigger enforce_external_video_post
  before insert or update of youtube_url, title, content on public.posts
  for each row execute function public.enforce_external_video_post();
