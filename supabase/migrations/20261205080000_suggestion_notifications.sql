-- Low-frequency algorithmic suggestion notices (people + communities).
-- Worker cron calls suggestion_notify_tick as service_role; inserts are
-- SECURITY DEFINER with per-user jwt impersonation (same pattern as engagement).
-- Mute prefs still only gate push/email — in-app rows always land.

set local lock_timeout = '5s';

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
    ('people_suggestion', 'content', 1, '^(.+) pode interessar-te\.$',
      '\1 may interest you.',
      '\1 pourrait vous intéresser.',
      '\1 puede interesarte.',
      '\1 anaweza kukuvutia.'),
    ('community_suggestion', 'title', 1, '^Comunidade para si$',
      'A community for you', 'Une communauté pour vous', 'Una comunidad para ti', 'Jumuiya kwako'),
    ('community_suggestion', 'content', 1, '^O grupo \"(.+)\" pode interessar-te\.$',
      'The group "\1" may interest you.',
      'Le groupe « \1 » pourrait vous intéresser.',
      'El grupo «\1» puede interesarte.',
      'Kikundi "\1" kinaweza kukuvutia.')
  ) as s(type, field, position, pattern, en, fr, es, sw)
  cross join (values ('en'), ('fr'), ('es'), ('sw')) as l(lang);

do $check$
begin
  if public.notification_category('people_suggestion') is distinct from 'community'
     or public.notification_category('community_suggestion') is distinct from 'community' then
    raise exception 'suggestion notifications: category map did not place suggestion types in community';
  end if;
end
$check$;
