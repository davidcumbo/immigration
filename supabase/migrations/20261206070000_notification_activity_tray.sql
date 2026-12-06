-- Activity tray fields + Short likes.
-- actor_id / actor_avatar / preview_media let the notifications page draw faces and
-- content thumbs without extra browser database reads (ceiling rule).
-- Soft-fail writers never block the underlying stamp/like/comment.
-- Rehearse inside BEGIN … ROLLBACK before applying (AGENTS.md).

set local lock_timeout = '5s';

alter table public.notifications
  add column if not exists actor_id uuid,
  add column if not exists actor_avatar text,
  add column if not exists preview_media text;

comment on column public.notifications.actor_id is
  'Member who caused the notice (liker, commenter, suggested person). Null for system rows.';
comment on column public.notifications.actor_avatar is
  'Avatar URL or media path of the actor, copied at write time.';
comment on column public.notifications.preview_media is
  'Content thumb (post image_url / short poster) for engagement rows.';

-- Keep suggestion in community; add short_like via like|stamp|suggestion already covered.
create or replace function public.notification_category(p_type text)
returns text
language sql
immutable
parallel safe
as $$
  select case
    when p_type ~ '(journey|document|panfilo|relocation|talent|application)' then 'journey'
    when p_type ~ '(booking|appointment|reminder|scheduling|session|mentoring)' then 'bookings'
    when p_type ~ '(community|help|group|event|companion|follow|message|story|comment|mention|like|stamp|suggestion|short)' then 'community'
    when p_type ~ '(business|moderation|verification|market|invitation|service|menu|accommodation|order|review|ads)' then 'business'
    else 'other'
  end;
$$;

-- ---------------------------------------------------------------------------
-- post_like — face + post cover
-- ---------------------------------------------------------------------------
create or replace function public.notify_post_like()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_author uuid;
  v_name text;
  v_avatar text;
  v_preview text;
begin
  select p.author_id, p.image_url into v_author, v_preview
    from public.posts p
   where p.id = new.post_id;

  if v_author is null or v_author = new.author_id then
    return new;
  end if;

  select coalesce(nullif(btrim(pr.full_name), ''), 'Alguém'),
         nullif(btrim(pr.avatar_url), '')
    into v_name, v_avatar
    from public.profiles pr
   where pr.id = new.author_id;

  insert into public.notifications (
    user_id, type, title, content, status, link_path, dedupe_key,
    actor_id, actor_avatar, preview_media
  )
  values (
    v_author,
    'post_like',
    'Novo gosto',
    coalesce(v_name, 'Alguém') || ' gostou da tua publicação.',
    'sent',
    '/post/' || new.post_id::text,
    'post_like:' || new.post_id::text || ':' || new.author_id::text,
    new.author_id,
    v_avatar,
    nullif(btrim(v_preview), '')
  )
  on conflict (dedupe_key) do nothing;

  return new;
exception
  when others then
    raise warning 'notify_post_like failed: %', sqlerrm;
    return new;
end;
$$;

revoke all on function public.notify_post_like() from public, anon, authenticated, service_role;

drop trigger if exists trg_stamps_notify_post_like on public.stamps;
create trigger trg_stamps_notify_post_like
  after insert on public.stamps
  for each row
  execute function public.notify_post_like();

-- ---------------------------------------------------------------------------
-- post_comment — face + post cover
-- ---------------------------------------------------------------------------
create or replace function public.notify_post_comment()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_author uuid;
  v_name text;
  v_avatar text;
  v_preview text;
begin
  if new.post_id is null then
    return new;
  end if;

  select p.author_id, p.image_url into v_author, v_preview
    from public.posts p
   where p.id = new.post_id;

  if v_author is null or v_author = new.author_id then
    return new;
  end if;

  select coalesce(nullif(btrim(pr.full_name), ''), 'Alguém'),
         nullif(btrim(pr.avatar_url), '')
    into v_name, v_avatar
    from public.profiles pr
   where pr.id = new.author_id;

  insert into public.notifications (
    user_id, type, title, content, status, link_path, dedupe_key,
    actor_id, actor_avatar, preview_media
  )
  values (
    v_author,
    'post_comment',
    'Novo comentário',
    coalesce(v_name, 'Alguém') || ' comentou na tua publicação.',
    'sent',
    '/post/' || new.post_id::text || '?comment=' || new.id::text,
    'post_comment:' || new.id::text,
    new.author_id,
    v_avatar,
    nullif(btrim(v_preview), '')
  )
  on conflict (dedupe_key) do nothing;

  return new;
exception
  when others then
    raise warning 'notify_post_comment failed: %', sqlerrm;
    return new;
end;
$$;

revoke all on function public.notify_post_comment() from public, anon, authenticated, service_role;

drop trigger if exists trg_comments_notify_post_comment on public.comments;
create trigger trg_comments_notify_post_comment
  after insert on public.comments
  for each row
  execute function public.notify_post_comment();

-- ---------------------------------------------------------------------------
-- short_like — face + short poster/thumbnail
-- ---------------------------------------------------------------------------
create or replace function public.notify_short_like()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_author uuid;
  v_name text;
  v_avatar text;
  v_preview text;
begin
  select s.author_user_id,
         coalesce(nullif(btrim(s.poster_path), ''), nullif(btrim(s.thumbnail_path), ''))
    into v_author, v_preview
    from public.shorts s
   where s.id = new.short_id
     and s.deleted_at is null;

  if v_author is null or v_author = new.user_id then
    return new;
  end if;

  select coalesce(nullif(btrim(pr.full_name), ''), 'Alguém'),
         nullif(btrim(pr.avatar_url), '')
    into v_name, v_avatar
    from public.profiles pr
   where pr.id = new.user_id;

  insert into public.notifications (
    user_id, type, title, content, status, link_path, dedupe_key,
    actor_id, actor_avatar, preview_media
  )
  values (
    v_author,
    'short_like',
    'Novo gosto',
    coalesce(v_name, 'Alguém') || ' gostou do teu short.',
    'sent',
    '/shorts?id=' || new.short_id::text,
    'short_like:' || new.short_id::text || ':' || new.user_id::text,
    new.user_id,
    v_avatar,
    v_preview
  )
  on conflict (dedupe_key) do nothing;

  return new;
exception
  when others then
    raise warning 'notify_short_like failed: %', sqlerrm;
    return new;
end;
$$;

revoke all on function public.notify_short_like() from public, anon, authenticated, service_role;

drop trigger if exists trg_short_likes_notify on public.short_likes;
create trigger trg_short_likes_notify
  after insert on public.short_likes
  for each row
  execute function public.notify_short_like();

-- ---------------------------------------------------------------------------
-- new_companion — store follower face
-- ---------------------------------------------------------------------------
create or replace function public.notify_new_follow(p_follower_id uuid, p_target_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_name text;
  v_avatar text;
begin
  select coalesce(nullif(btrim(full_name), ''), 'Alguém'),
         nullif(btrim(avatar_url), '')
    into v_name, v_avatar
    from public.profiles
   where id = p_follower_id;

  insert into public.notifications (
    user_id, type, title, content, status, link_path, dedupe_key,
    actor_id, actor_avatar
  )
  values (
    p_target_id,
    'new_companion',
    'Novo companheiro',
    coalesce(v_name, 'Alguém') || ' começou a acompanhar-te.',
    'sent',
    '/profile/' || p_follower_id,
    'follow:' || p_follower_id || ':' || p_target_id,
    p_follower_id,
    v_avatar
  )
  on conflict (dedupe_key) do nothing;
end;
$$;

revoke all on function public.notify_new_follow(uuid, uuid) from public, anon, authenticated;
grant execute on function public.notify_new_follow(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- suggestion_notify_tick — copy avatar from rec display
-- ---------------------------------------------------------------------------
create or replace function public.suggestion_notify_tick(p_batch integer default 25)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_batch integer := greatest(1, least(coalesce(p_batch, 25), 50));
  v_day text := to_char((timezone('utc', now())), 'YYYYMMDD');
  v_uid uuid;
  v_prev_sub text := current_setting('request.jwt.claim.sub', true);
  v_prev_claims text := current_setting('request.jwt.claims', true);
  v_scanned integer := 0;
  v_people integer := 0;
  v_communities integer := 0;
  v_rec jsonb;
  v_item jsonb;
  v_id uuid;
  v_name text;
  v_avatar text;
  v_rows integer;
begin
  for v_uid in
    select d.user_id
      from (
        select distinct on (t.user_id) t.user_id, t.last_seen_at
          from public.device_push_tokens t
         where t.last_seen_at > now() - interval '7 days'
         order by t.user_id, t.last_seen_at desc
      ) d
     where not (
       exists (
         select 1 from public.notifications n
          where n.user_id = d.user_id
            and n.dedupe_key = 'people_suggestion:day:' || d.user_id::text || ':' || v_day
       )
       and exists (
         select 1 from public.notifications n
          where n.user_id = d.user_id
            and n.dedupe_key = 'community_suggestion:day:' || d.user_id::text || ':' || v_day
       )
     )
     order by d.last_seen_at desc
     limit v_batch
  loop
    v_scanned := v_scanned + 1;
    begin
      perform set_config('request.jwt.claim.sub', v_uid::text, true);
      perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_uid, 'role', 'authenticated')::text,
        true
      );

      begin
        v_rec := public.rec_recommend('people', 1, 0);
        v_item := case when jsonb_typeof(v_rec->'items') = 'array' then v_rec->'items'->0 else null end;
        if v_item is not null and jsonb_typeof(v_item) = 'object' then
          begin
            v_id := nullif(v_item->>'id', '')::uuid;
          exception when others then
            v_id := null;
          end;
          v_name := coalesce(nullif(btrim(v_item #>> '{display,fullName}'), ''), 'Alguém');
          v_avatar := nullif(btrim(v_item #>> '{display,avatarUrl}'), '');
          if v_id is not null and v_id is distinct from v_uid then
            insert into public.notifications (
              user_id, type, title, content, status, link_path, dedupe_key,
              actor_id, actor_avatar
            )
            values (
              v_uid,
              'people_suggestion',
              'Pessoa para conhecer',
              v_name || ' pode interessar-te.',
              'sent',
              '/profile/' || v_id::text,
              'people_suggestion:day:' || v_uid::text || ':' || v_day,
              v_id,
              v_avatar
            )
            on conflict (dedupe_key) do nothing;
            get diagnostics v_rows = row_count;
            if v_rows > 0 then
              v_people := v_people + 1;
            end if;
          end if;
        end if;
      exception when others then
        raise warning 'suggestion_notify_tick people %: %', v_uid, sqlerrm;
      end;

      begin
        v_rec := public.rec_recommend('communities', 1, 0);
        v_item := case when jsonb_typeof(v_rec->'items') = 'array' then v_rec->'items'->0 else null end;
        if v_item is not null and jsonb_typeof(v_item) = 'object' then
          begin
            v_id := nullif(v_item->>'id', '')::uuid;
          exception when others then
            v_id := null;
          end;
          v_name := coalesce(nullif(btrim(v_item #>> '{display,name}'), ''), 'grupo');
          v_avatar := coalesce(
            nullif(btrim(v_item #>> '{display,avatarUrl}'), ''),
            nullif(btrim(v_item #>> '{display,coverUrl}'), '')
          );
          if v_id is not null then
            insert into public.notifications (
              user_id, type, title, content, status, link_path, dedupe_key,
              actor_id, actor_avatar
            )
            values (
              v_uid,
              'community_suggestion',
              'Comunidade para si',
              'O grupo "' || v_name || '" pode interessar-te.',
              'sent',
              '/chat-group/' || v_id::text,
              'community_suggestion:day:' || v_uid::text || ':' || v_day,
              v_id,
              v_avatar
            )
            on conflict (dedupe_key) do nothing;
            get diagnostics v_rows = row_count;
            if v_rows > 0 then
              v_communities := v_communities + 1;
            end if;
          end if;
        end if;
      exception when others then
        raise warning 'suggestion_notify_tick communities %: %', v_uid, sqlerrm;
      end;
    exception when others then
      raise warning 'suggestion_notify_tick user %: %', v_uid, sqlerrm;
    end;
  end loop;

  perform set_config('request.jwt.claim.sub', coalesce(v_prev_sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(v_prev_claims, ''), true);

  return jsonb_build_object(
    'scanned', v_scanned,
    'people', v_people,
    'communities', v_communities
  );
end;
$$;

revoke all on function public.suggestion_notify_tick(integer) from public, anon, authenticated;
grant execute on function public.suggestion_notify_tick(integer) to service_role;

-- Translations for short_like (PT stored on the row).
delete from public.notification_translations where type = 'short_like';
insert into public.notification_translations (type, field, lang, position, pattern, template)
select s.type, s.field, l.lang, s.position, s.pattern,
       case l.lang when 'en' then s.en when 'fr' then s.fr when 'es' then s.es else s.sw end
  from (values
    ('short_like', 'title', 1, '^Novo gosto$',
      'New like', 'Nouveau j''aime', 'Nuevo me gusta', 'Like mpya'),
    ('short_like', 'content', 1, '^(.+) gostou do teu short\.$',
      '\1 liked your short.',
      '\1 a aimé votre short.',
      '\1 le gustó tu short.',
      '\1 amependa short yako.')
  ) as s(type, field, position, pattern, en, fr, es, sw)
  cross join (values ('en'), ('fr'), ('es'), ('sw')) as l(lang);

do $$
begin
  if to_regprocedure('public.notify_short_like()') is null then
    raise exception 'notify_short_like missing';
  end if;
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'notifications' and column_name = 'actor_avatar'
  ) then
    raise exception 'notifications.actor_avatar missing';
  end if;
end $$;
