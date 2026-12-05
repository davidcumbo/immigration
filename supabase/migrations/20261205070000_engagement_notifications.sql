-- Engagement notices: post like (stamp), post comment, new group topic.
-- Writers are SECURITY DEFINER triggers next to the existing counter triggers —
-- the same pattern as notify_new_follow. No client INSERT into notifications.
--
-- Types:
--   post_like            — someone stamped the member's post
--   post_comment         — someone commented on the member's post (mentions stay separate)
--   group_topic_created  — a new topic opened in a group the member belongs to
--
-- Rehearse inside BEGIN … ROLLBACK before applying (AGENTS.md).

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Category: post_like must land in community (comment/group already match).
-- ---------------------------------------------------------------------------
create or replace function public.notification_category(p_type text)
returns text
language sql
immutable
parallel safe
as $$
  select case
    when p_type ~ '(journey|document|panfilo|relocation|talent|application)' then 'journey'
    when p_type ~ '(booking|appointment|reminder|scheduling|session|mentoring)' then 'bookings'
    when p_type ~ '(community|help|group|event|companion|follow|message|story|comment|mention|like|stamp)' then 'community'
    when p_type ~ '(business|moderation|verification|market|invitation|service|menu|accommodation|order|review|ads)' then 'business'
    else 'other'
  end;
$$;

comment on function public.notification_category(text) is
  'The category of a notification type, by the words in it: journey, bookings, community, business or other. Coarse on purpose; the first match wins.';

-- ---------------------------------------------------------------------------
-- 2. post_like — AFTER INSERT on stamps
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
begin
  select p.author_id into v_author
    from public.posts p
   where p.id = new.post_id;

  if v_author is null or v_author = new.author_id then
    return new;
  end if;

  select coalesce(nullif(btrim(pr.full_name), ''), 'Alguém') into v_name
    from public.profiles pr
   where pr.id = new.author_id;

  insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
  values (
    v_author,
    'post_like',
    'Novo gosto',
    coalesce(v_name, 'Alguém') || ' gostou da tua publicação.',
    'sent',
    '/post/' || new.post_id::text,
    'post_like:' || new.post_id::text || ':' || new.author_id::text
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
-- 3. post_comment — AFTER INSERT on comments (post comments only)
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
begin
  if new.post_id is null then
    return new;
  end if;

  select p.author_id into v_author
    from public.posts p
   where p.id = new.post_id;

  if v_author is null or v_author = new.author_id then
    return new;
  end if;

  select coalesce(nullif(btrim(pr.full_name), ''), 'Alguém') into v_name
    from public.profiles pr
   where pr.id = new.author_id;

  insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
  values (
    v_author,
    'post_comment',
    'Novo comentário',
    coalesce(v_name, 'Alguém') || ' comentou na tua publicação.',
    'sent',
    '/post/' || new.post_id::text || '?comment=' || new.id::text,
    'post_comment:' || new.id::text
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
-- 4. group_topic_created — AFTER INSERT on group_topics
-- ---------------------------------------------------------------------------
create or replace function public.notify_group_topic_created()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_group_name text;
  v_creator_name text;
  v_member record;
begin
  if new.group_id is null or new.deleted_at is not null then
    return new;
  end if;

  select coalesce(nullif(btrim(g.name), ''), 'grupo') into v_group_name
    from public.community_groups g
   where g.id = new.group_id;

  select coalesce(nullif(btrim(pr.full_name), ''), 'Alguém') into v_creator_name
    from public.profiles pr
   where pr.id = new.created_by;

  for v_member in
    select gm.user_id
      from public.group_members gm
     where gm.group_id = new.group_id
       and gm.user_id is distinct from new.created_by
       and coalesce(gm.notifications, true)
  loop
    begin
      insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
      values (
        v_member.user_id,
        'group_topic_created',
        'Novo tema no grupo',
        coalesce(v_creator_name, 'Alguém') || ' criou o tema "' || coalesce(nullif(btrim(new.name), ''), 'Tema')
          || '" no grupo ' || coalesce(v_group_name, 'grupo') || '. Dá a tua opinião.',
        'sent',
        '/chat-group/' || new.group_id::text || '?topic=' || new.id::text,
        'group_topic_created:' || new.id::text || ':' || v_member.user_id::text
      )
      on conflict (dedupe_key) do nothing;
    exception
      when others then
        raise warning 'notify_group_topic_created member %: %', v_member.user_id, sqlerrm;
    end;
  end loop;

  return new;
exception
  when others then
    raise warning 'notify_group_topic_created failed: %', sqlerrm;
    return new;
end;
$$;

revoke all on function public.notify_group_topic_created() from public, anon, authenticated, service_role;

drop trigger if exists trg_group_topics_notify_created on public.group_topics;
create trigger trg_group_topics_notify_created
  after insert on public.group_topics
  for each row
  execute function public.notify_group_topic_created();

-- ---------------------------------------------------------------------------
-- 5. Catalogue translations (en/fr/es/sw) — PT is the stored source text.
-- ---------------------------------------------------------------------------
delete from public.notification_translations
 where type in ('post_like', 'post_comment', 'group_topic_created');

insert into public.notification_translations (type, field, lang, position, pattern, template)
select s.type, s.field, l.lang, s.position, s.pattern,
       case l.lang when 'en' then s.en when 'fr' then s.fr when 'es' then s.es else s.sw end
  from (values
    ('post_like', 'title', 1, '^Novo gosto$',
      'New like', 'Nouveau j''aime', 'Nuevo me gusta', 'Like mpya'),
    ('post_like', 'content', 1, '^(.+) gostou da tua publicação\.$',
      '\1 liked your post.',
      '\1 a aimé votre publication.',
      '\1 le gustó tu publicación.',
      '\1 amependa chapisho lako.'),
    ('post_comment', 'title', 1, '^Novo comentário$',
      'New comment', 'Nouveau commentaire', 'Nuevo comentario', 'Maoni mapya'),
    ('post_comment', 'content', 1, '^(.+) comentou na tua publicação\.$',
      '\1 commented on your post.',
      '\1 a commenté votre publication.',
      '\1 comentó en tu publicación.',
      '\1 ametoa maoni kwenye chapisho lako.'),
    ('group_topic_created', 'title', 1, '^Novo tema no grupo$',
      'New topic in the group', 'Nouveau sujet dans le groupe', 'Nuevo tema en el grupo', 'Mada mpya katika kikundi'),
    ('group_topic_created', 'content', 1,
      '^(.+) criou o tema \"(.+)\" no grupo (.+)\. Dá a tua opinião\.$',
      '\1 created the topic "\2" in the group \3. Share your view.',
      '\1 a créé le sujet « \2 » dans le groupe \3. Donnez votre avis.',
      '\1 creó el tema «\2» en el grupo \3. Da tu opinión.',
      '\1 ameunda mada "\2" katika kikundi \3. Toa maoni yako.')
  ) as s(type, field, position, pattern, en, fr, es, sw)
  cross join (values ('en'), ('fr'), ('es'), ('sw')) as l(lang);

-- Self-check: the new types mute with community (platform suite applies preferences before this file).
do $check$
begin
  if public.notification_category('post_like') is distinct from 'community'
     or public.notification_category('post_comment') is distinct from 'community'
     or public.notification_category('group_topic_created') is distinct from 'community' then
    raise exception 'engagement notifications: category map did not place the new types in community';
  end if;
end
$check$;
