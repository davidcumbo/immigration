-- Solo traveler in relationship mode ("O que busca?").
-- looking_for gains 'solo_travel'; countries_to_visit (≥10 ISO codes when solo),
-- interested_in (masculino|feminino — who to travel with). Mutual likes that share
-- at least one visit country notify both people (in-app) and keep the existing
-- contacts path via dating_matches().

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Columns + looking_for check
-- ---------------------------------------------------------------------------
do $drop_looking$
declare
  r record;
begin
  for r in
    select c.conname
      from pg_constraint c
     where c.conrelid = 'public.dating_profiles'::regclass
       and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ilike '%looking_for%'
  loop
    execute format('alter table public.dating_profiles drop constraint %I', r.conname);
  end loop;
end
$drop_looking$;

alter table public.dating_profiles
  add constraint dating_profiles_looking_for_check
  check (looking_for in ('dating', 'friendship', 'both', 'solo_travel'));

alter table public.dating_profiles
  add column if not exists countries_to_visit text[] not null default '{}'::text[];

alter table public.dating_profiles
  add column if not exists interested_in text
    check (interested_in is null or interested_in in ('masculino', 'feminino'));

comment on column public.dating_profiles.countries_to_visit is
  'ISO 3166-1 alpha-2 countries the solo traveler wants to visit. Required (≥10) when looking_for = solo_travel.';
comment on column public.dating_profiles.interested_in is
  'Gender the solo traveler wants to travel with (profiles.gender values). Required when looking_for = solo_travel.';

create index if not exists dating_profiles_countries_to_visit_gin
  on public.dating_profiles using gin (countries_to_visit)
  where looking_for = 'solo_travel' and participating;

-- ---------------------------------------------------------------------------
-- 2. Guard: solo_travel must carry ≥10 distinct A-Z country codes + interested_in
-- ---------------------------------------------------------------------------
create or replace function public.dating_profiles_solo_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_codes text[];
begin
  if new.looking_for is distinct from 'solo_travel' then
    return new;
  end if;

  if new.interested_in is null then
    raise exception 'dating_solo_need_interested'
      using errcode = 'check_violation',
            hint = 'dating_solo_need_interested';
  end if;

  select coalesce(array_agg(distinct upper(c)), '{}'::text[])
    into v_codes
    from unnest(coalesce(new.countries_to_visit, '{}'::text[])) as c
   where c ~ '^[A-Za-z]{2}$';

  new.countries_to_visit := v_codes;

  if coalesce(cardinality(v_codes), 0) < 10 then
    raise exception 'dating_solo_need_countries'
      using errcode = 'check_violation',
            hint = 'dating_solo_need_countries';
  end if;

  return new;
end;
$$;

revoke all on function public.dating_profiles_solo_guard() from public, anon, authenticated;
grant execute on function public.dating_profiles_solo_guard() to authenticated;

drop trigger if exists dating_profiles_solo_guard on public.dating_profiles;
create trigger dating_profiles_solo_guard
  before insert or update on public.dating_profiles
  for each row execute function public.dating_profiles_solo_guard();

-- ---------------------------------------------------------------------------
-- 3. Discovery + matches expose solo fields (never contacts in discover)
-- ---------------------------------------------------------------------------
create or replace function public.dating_discover(p_limit integer default 200, p_offset integer default 0)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(row_json order by updated_at desc, user_id), '[]'::jsonb)
    from (
      select d.user_id, d.updated_at,
             jsonb_build_object(
               'user_id', d.user_id,
               'looking_for', d.looking_for,
               'interests', d.interests,
               'countries_to_visit', case when d.looking_for = 'solo_travel' then d.countries_to_visit else '{}'::text[] end,
               'interested_in', case when d.looking_for = 'solo_travel' then d.interested_in end,
               'profile', jsonb_build_object(
                 'id', p.id, 'full_name', p.full_name, 'avatar_url', p.avatar_url, 'bio', p.bio,
                 'gender', p.gender, 'birth_date', p.birth_date,
                 'origin_city', p.origin_city, 'origin_country', p.origin_country,
                 'current_city', p.current_city, 'country', p.country)
             ) as row_json
        from public.dating_profiles d
        join public.profiles p on p.id = d.user_id
       where auth.uid() is not null
         and d.participating
         and d.user_id <> auth.uid()
         and coalesce(p.is_banned, false) = false
         and coalesce(p.status, 'active') = 'active'
         and d.user_id <> all (coalesce((select public.rec_excluded_user_ids(auth.uid())), '{}'::uuid[]))
         -- Solo traveler viewers only see other solo travelers of the gender they
         -- chose, who share at least one visit country (and reciprocate interest).
         and (
           not exists (
             select 1 from public.dating_profiles me
              where me.user_id = auth.uid() and me.looking_for = 'solo_travel')
           or (
             d.looking_for = 'solo_travel'
             and exists (
               select 1 from public.dating_profiles me
                where me.user_id = auth.uid()
                  and me.looking_for = 'solo_travel'
                  and me.interested_in is not null
                  and p.gender = me.interested_in
                  and (d.interested_in is null or d.interested_in = (
                        select pr.gender from public.profiles pr where pr.id = auth.uid()))
                  and me.countries_to_visit && d.countries_to_visit)
           )
         )
       order by d.updated_at desc, d.user_id
       limit least(greatest(coalesce(p_limit, 200), 1), 200)
      offset greatest(coalesce(p_offset, 0), 0)
    ) page;
$$;

revoke all on function public.dating_discover(integer, integer) from public, anon;
grant execute on function public.dating_discover(integer, integer) to authenticated;

create or replace function public.dating_matches()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'user_id', p.id,
             'looking_for', case when d.participating then d.looking_for end,
             'interests', case when d.participating then d.interests else '{}'::text[] end,
             'countries_to_visit', case when d.participating and d.looking_for = 'solo_travel' then d.countries_to_visit else '{}'::text[] end,
             'interested_in', case when d.participating and d.looking_for = 'solo_travel' then d.interested_in end,
             'whatsapp', case when d.participating then d.whatsapp end,
             'instagram', case when d.participating then d.instagram end,
             'profile', jsonb_build_object(
               'id', p.id, 'full_name', p.full_name, 'avatar_url', p.avatar_url, 'bio', p.bio,
               'gender', p.gender, 'birth_date', p.birth_date,
               'origin_city', p.origin_city, 'origin_country', p.origin_country,
               'current_city', p.current_city, 'country', p.country)
           )
           order by greatest(mine.created_at, theirs.created_at) desc, p.id), '[]'::jsonb)
    from public.dating_likes mine
    join public.dating_likes theirs
      on theirs.liker_id = mine.liked_id and theirs.liked_id = mine.liker_id
    join public.profiles p on p.id = mine.liked_id
    left join public.dating_profiles d on d.user_id = mine.liked_id
   where auth.uid() is not null
     and mine.liker_id = auth.uid()
     and coalesce(p.is_banned, false) = false
     and coalesce(p.status, 'active') = 'active'
     and mine.liked_id <> all (coalesce((select public.rec_excluded_user_ids(auth.uid())), '{}'::uuid[]));
$$;

revoke all on function public.dating_matches() from public, anon;
grant execute on function public.dating_matches() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Notify both people when a mutual like shares a solo-travel country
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
    when p_type ~ '(community|help|group|event|companion|follow|message|story|comment|mention|like|stamp|suggestion|dating)' then 'community'
    when p_type ~ '(business|moderation|verification|market|invitation|service|menu|accommodation|order|review|ads)' then 'business'
    else 'other'
  end;
$$;

comment on function public.notification_category(text) is
  'The category of a notification type, by the words in it: journey, bookings, community, business or other. Coarse on purpose; the first match wins.';

create or replace function public.notify_dating_solo_match()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_other uuid;
  v_a_name text;
  v_b_name text;
  v_overlap text[];
  v_pair_lo uuid;
  v_pair_hi uuid;
begin
  -- Only fire when this insert completes a mutual like.
  if not exists (
       select 1 from public.dating_likes
        where liker_id = new.liked_id and liked_id = new.liker_id) then
    return new;
  end if;

  select coalesce(array_agg(distinct c), '{}'::text[])
    into v_overlap
    from (
      select unnest(a.countries_to_visit) as c
        from public.dating_profiles a
       where a.user_id = new.liker_id
         and a.looking_for = 'solo_travel'
         and a.participating
      intersect
      select unnest(b.countries_to_visit) as c
        from public.dating_profiles b
       where b.user_id = new.liked_id
         and b.looking_for = 'solo_travel'
         and b.participating
    ) shared;

  if coalesce(cardinality(v_overlap), 0) = 0 then
    return new;
  end if;

  select coalesce(nullif(btrim(full_name), ''), 'Alguém') into v_a_name
    from public.profiles where id = new.liker_id;
  select coalesce(nullif(btrim(full_name), ''), 'Alguém') into v_b_name
    from public.profiles where id = new.liked_id;

  v_pair_lo := least(new.liker_id, new.liked_id);
  v_pair_hi := greatest(new.liker_id, new.liked_id);

  insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
  values
    (new.liker_id, 'dating_solo_match', 'Match Solo traveler',
     coalesce(v_b_name, 'Alguém') || ' também quer visitar um dos teus países. Podem entrar em contacto.',
     'sent', '/relationships?section=connections',
     'dating_solo_match:' || v_pair_lo::text || ':' || v_pair_hi::text || ':' || new.liker_id::text),
    (new.liked_id, 'dating_solo_match', 'Match Solo traveler',
     coalesce(v_a_name, 'Alguém') || ' também quer visitar um dos teus países. Podem entrar em contacto.',
     'sent', '/relationships?section=connections',
     'dating_solo_match:' || v_pair_lo::text || ':' || v_pair_hi::text || ':' || new.liked_id::text)
  on conflict (dedupe_key) do nothing;

  return new;
exception
  when others then
    raise warning 'notify_dating_solo_match failed: %', sqlerrm;
    return new;
end;
$$;

revoke all on function public.notify_dating_solo_match() from public, anon, authenticated, service_role;

drop trigger if exists trg_dating_likes_notify_solo_match on public.dating_likes;
create trigger trg_dating_likes_notify_solo_match
  after insert on public.dating_likes
  for each row execute function public.notify_dating_solo_match();

delete from public.notification_translations where type = 'dating_solo_match';

insert into public.notification_translations (type, field, lang, position, pattern, template)
select s.type, s.field, l.lang, s.position, s.pattern,
       case l.lang when 'en' then s.en when 'fr' then s.fr when 'es' then s.es else s.sw end
  from (values
    ('dating_solo_match', 'title', 1, '^Match Solo traveler$',
      'Solo traveler match', 'Match Solo traveler', 'Match Solo traveler', 'Mechi ya Solo traveler'),
    ('dating_solo_match', 'content', 1,
      '^(.+) também quer visitar um dos teus países\. Podem entrar em contacto\.$',
      '\1 also wants to visit one of your countries. You can get in touch.',
      '\1 veut aussi visiter un de vos pays. Vous pouvez entrer en contact.',
      '\1 también quiere visitar uno de tus países. Pueden ponerse en contacto.',
      '\1 pia anataka kutembelea moja ya nchi zako. Mnaweza kuwasiliana.')
  ) as s(type, field, position, pattern, en, fr, es, sw)
  cross join (values ('en'), ('fr'), ('es'), ('sw')) as l(lang);

do $check$
begin
  if public.notification_category('dating_solo_match') is distinct from 'community' then
    raise exception 'dating solo traveler: notification_category did not place dating_solo_match in community';
  end if;
  if not exists (
       select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'dating_profiles' and column_name = 'countries_to_visit') then
    raise exception 'dating solo traveler: countries_to_visit missing';
  end if;
end
$check$;
