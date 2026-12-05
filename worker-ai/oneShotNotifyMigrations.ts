/**
 * TEMPORARY one-shot: apply notify/pins SQL via immigration-ai DATABASE_URL.
 * Delete this module and its route after a successful production apply.
 */
import postgres from 'postgres';

export type MigrationFile = { version: string; name: string; sql: string };

export const NOTIFY_MIGRATIONS: MigrationFile[] = [
  {
    version: '20261205003000',
    name: '20261205003000_drop_himmih_pins.sql',
    sql: `-- Remove HIMMIH Pins (geo spatial product): tables, RPCs, report pin target, profile avatar trigger.

-- Profile trigger that auto-created a map avatar row.
drop trigger if exists trg_profiles_pin_map_avatar on public.profiles;

-- Functions / RPCs (signatures from 20260807 / 20261114).
drop function if exists public.get_nearby_geo_pins(double precision, double precision, double precision);
drop function if exists public.get_pin_map_avatars(double precision, double precision, double precision, double precision);
drop function if exists public.list_geo_pin_comments(uuid, integer);
drop function if exists public.ensure_pin_map_avatar();
drop function if exists public.set_pin_map_avatars_updated_at();
drop function if exists public.set_geo_pins_updated_at();
drop function if exists public.force_geo_pins_created_at();
drop function if exists public.enforce_geo_pins_rate_limit();

-- Dependent tables first.
drop table if exists public.geo_pin_comments cascade;
drop table if exists public.geo_pin_reactions cascade;
drop table if exists public.pin_map_avatars cascade;
drop table if exists public.geo_pins cascade;

-- Reports no longer target a pin.
alter table public.reports drop column if exists pin_id;

-- Snapshot trigger: keep post / message / short; drop the geo_pins branch.
create or replace function public.reports_capture_subject()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  new.subject_snapshot := left(coalesce(
    (select coalesce(nullif(p.title, ''), p.content) from public.posts p where p.id = new.post_id),
    (select m.text from public.messages m where m.id = new.message_id and m.type = 'text'),
    (select s.caption from public.shorts s where s.id = new.short_id)), 500);
  return new;
end;
$$;
revoke all on function public.reports_capture_subject() from public, anon, authenticated, service_role;`,
  },
  {
    version: '20261205070000',
    name: '20261205070000_engagement_notifications.sql',
    sql: `-- Engagement notices: post like (stamp), post comment, new group topic.
-- Writers are SECURITY DEFINER triggers next to the existing counter triggers —
-- the same pattern as notify_new_follow. No client INSERT into notifications.
--
-- Types:
--   post_like            — someone stamped the member's post
--   post_comment         — someone commented on the member's post (mentions stay separate)
--   group_topic_created  — a new topic opened in a group the member belongs to
--
-- Rehearse inside BEGIN … ROLLBACK before applying (AGENTS.md).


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
    ('post_like', 'content', 1, '^(.+) gostou da tua publicação\\.$',
      '\\1 liked your post.',
      '\\1 a aimé votre publication.',
      '\\1 le gustó tu publicación.',
      '\\1 amependa chapisho lako.'),
    ('post_comment', 'title', 1, '^Novo comentário$',
      'New comment', 'Nouveau commentaire', 'Nuevo comentario', 'Maoni mapya'),
    ('post_comment', 'content', 1, '^(.+) comentou na tua publicação\\.$',
      '\\1 commented on your post.',
      '\\1 a commenté votre publication.',
      '\\1 comentó en tu publicación.',
      '\\1 ametoa maoni kwenye chapisho lako.'),
    ('group_topic_created', 'title', 1, '^Novo tema no grupo$',
      'New topic in the group', 'Nouveau sujet dans le groupe', 'Nuevo tema en el grupo', 'Mada mpya katika kikundi'),
    ('group_topic_created', 'content', 1,
      '^(.+) criou o tema \\"(.+)\\" no grupo (.+)\\. Dá a tua opinião\\.$',
      '\\1 created the topic "\\2" in the group \\3. Share your view.',
      '\\1 a créé le sujet « \\2 » dans le groupe \\3. Donnez votre avis.',
      '\\1 creó el tema «\\2» en el grupo \\3. Da tu opinión.',
      '\\1 ameunda mada "\\2" katika kikundi \\3. Toa maoni yako.')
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
$check$;`,
  },
  {
    version: '20261205080000',
    name: '20261205080000_suggestion_notifications.sql',
    sql: `-- Low-frequency algorithmic suggestion notices (people + communities).
-- Worker cron calls suggestion_notify_tick as service_role; inserts are
-- SECURITY DEFINER with per-user jwt impersonation (same pattern as engagement).
-- Mute prefs still only gate push/email — in-app rows always land.


-- Keep engagement tokens; add suggestion so people_suggestion is community.
create or replace function public.notification_category(p_type text)
returns text
language sql
immutable
parallel safe
as $$
  select case
    when p_type ~ '(journey|document|panfilo|relocation|talent|application)' then 'journey'
    when p_type ~ '(booking|appointment|reminder|scheduling|session|mentoring)' then 'bookings'
    when p_type ~ '(community|help|group|event|companion|follow|message|story|comment|mention|like|stamp|suggestion)' then 'community'
    when p_type ~ '(business|moderation|verification|market|invitation|service|menu|accommodation|order|review|ads)' then 'business'
    else 'other'
  end;
$$;

comment on function public.notification_category(text) is
  'The category of a notification type, by the words in it: journey, bookings, community, business or other. Coarse on purpose; the first match wins.';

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
          if v_id is not null and v_id is distinct from v_uid then
            insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
            values (
              v_uid,
              'people_suggestion',
              'Pessoa para conhecer',
              v_name || ' pode interessar-te.',
              'sent',
              '/profile/' || v_id::text,
              'people_suggestion:day:' || v_uid::text || ':' || v_day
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
          if v_id is not null then
            insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
            values (
              v_uid,
              'community_suggestion',
              'Comunidade para si',
              'O grupo "' || v_name || '" pode interessar-te.',
              'sent',
              '/chat-group/' || v_id::text,
              'community_suggestion:day:' || v_uid::text || ':' || v_day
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

comment on function public.suggestion_notify_tick(integer) is
  'Worker cron: at most one people_suggestion and one community_suggestion per active member per UTC day.';

delete from public.notification_translations
 where type in ('people_suggestion', 'community_suggestion');

insert into public.notification_translations (type, field, lang, position, pattern, template)
select s.type, s.field, l.lang, s.position, s.pattern,
       case l.lang when 'en' then s.en when 'fr' then s.fr when 'es' then s.es else s.sw end
  from (values
    ('people_suggestion', 'title', 1, '^Pessoa para conhecer$',
      'Someone to meet', 'Quelqu''un à rencontrer', 'Alguien para conocer', 'Mtu wa kukutana'),
    ('people_suggestion', 'content', 1, '^(.+) pode interessar-te\\.$',
      '\\1 may interest you.',
      '\\1 pourrait vous intéresser.',
      '\\1 puede interesarte.',
      '\\1 anaweza kukuvutia.'),
    ('community_suggestion', 'title', 1, '^Comunidade para si$',
      'A community for you', 'Une communauté pour vous', 'Una comunidad para ti', 'Jumuiya kwako'),
    ('community_suggestion', 'content', 1, '^O grupo \\"(.+)\\" pode interessar-te\\.$',
      'The group "\\1" may interest you.',
      'Le groupe « \\1 » pourrait vous intéresser.',
      'El grupo «\\1» puede interesarte.',
      'Kikundi "\\1" kinaweza kukuvutia.')
  ) as s(type, field, position, pattern, en, fr, es, sw)
  cross join (values ('en'), ('fr'), ('es'), ('sw')) as l(lang);

do $check$
begin
  if public.notification_category('people_suggestion') is distinct from 'community'
     or public.notification_category('community_suggestion') is distinct from 'community' then
    raise exception 'suggestion notifications: category map did not place suggestion types in community';
  end if;
end
$check$;`,
  },
];

export type ApplyResult = {
  version: string;
  name: string;
  status: 'applied' | 'skipped' | 'failed';
  error?: string;
};

export async function applyNotifyMigrations(databaseUrl: string): Promise<{
  ok: boolean;
  results: ApplyResult[];
  verify: { notify_post_like: boolean; suggestion_tick: boolean; versions: number } | null;
}> {
  const sql = postgres(databaseUrl, {
    max: 1,
    prepare: false,
    connect_timeout: 20,
    idle_timeout: 5,
    ssl: 'require',
  });
  const results: ApplyResult[] = [];
  try {
    for (const m of NOTIFY_MIGRATIONS) {
      try {
        const existing = await sql`
          select 1 as ok
            from supabase_migrations.schema_migrations
           where version = ${m.version}
           limit 1
        `;
        if (existing.length > 0) {
          results.push({ version: m.version, name: m.name, status: 'skipped' });
          continue;
        }
        // One transaction per file. Session pooler supports DDL.
        await (sql as unknown as { unsafe: (q: string) => Promise<unknown> }).unsafe(
          `BEGIN;\nSET LOCAL lock_timeout = '5s';\n${m.sql}\nINSERT INTO supabase_migrations.schema_migrations (version) VALUES ('${m.version}') ON CONFLICT DO NOTHING;\nCOMMIT;`,
        );
        results.push({ version: m.version, name: m.name, status: 'applied' });
      } catch (err) {
        const message = err instanceof Error ? err.message.slice(0, 400) : String(err).slice(0, 400);
        results.push({ version: m.version, name: m.name, status: 'failed', error: message });
        return { ok: false, results, verify: null };
      }
    }
    const verifyRows = await sql`
      select
        (to_regprocedure('public.notify_post_like()') is not null) as notify_post_like,
        (to_regprocedure('public.suggestion_notify_tick(integer)') is not null) as suggestion_tick,
        (
          select count(*)::int
            from supabase_migrations.schema_migrations
           where version in ('20261205003000', '20261205070000', '20261205080000')
        ) as versions
    `;
    const row = verifyRows[0] as {
      notify_post_like: boolean;
      suggestion_tick: boolean;
      versions: number;
    };
    const verify = {
      notify_post_like: Boolean(row.notify_post_like),
      suggestion_tick: Boolean(row.suggestion_tick),
      versions: Number(row.versions) || 0,
    };
    return {
      ok: verify.suggestion_tick && verify.versions >= 3,
      results,
      verify,
    };
  } finally {
    await sql.end({ timeout: 2 }).catch(() => undefined);
  }
}
