-- Conversation heat on tip feed_group_topics (after event-chat filters).
-- Sparse boost (few messages) stays; recent messages in the last 24h add a
-- second term. Constants mirror src/lib/groupTopicViral.ts.
-- Base body = production tip after 20261206020000 (event_id exclusions).

create or replace function public.feed_group_topics(p_limit integer default 12)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_limit integer := least(greatest(coalesce(p_limit, 12), 1), 24);
  v_origin text;
  v_here text;
  v_dest text;
  v_items jsonb;
  -- Sparse → viral. Cap and max must stay in step with groupTopicViral.ts.
  v_viral_max numeric := 420;
  v_viral_cap integer := 30;
  -- Conversation heat (recent window).
  v_convo_max numeric := 360;
  v_convo_recent_cap integer := 20;
  v_convo_hours integer := 24;
begin
  if v_uid is null then
    return jsonb_build_object('items', '[]'::jsonb);
  end if;

  select p.origin_country_code, p.country_code, p.destination_country_code
    into v_origin, v_here, v_dest
  from public.profiles p
  where p.id = v_uid;

  select coalesce(jsonb_agg(row_to_json(q)::jsonb), '[]'::jsonb)
    into v_items
  from (
    select
      s.id,
      s.name,
      s.color,
      s.group_id,
      s.group_name,
      s.group_banner_url,
      s.group_flag,
      s.expires_at,
      s.created_at,
      s.is_member,
      s.message_count,
      s.recent_message_count,
      s.viral,
      s.participant_avatars,
      s.participant_count
    from (
      select
        t.id,
        left(trim(t.name), 120) as name,
        case
          when t.color ~ '^#[0-9A-Fa-f]{6}$' then lower(t.color)
          else '#000000'
        end as color,
        t.group_id,
        left(coalesce(nullif(trim(g.name), ''), ''), 120) as group_name,
        left(coalesce(nullif(btrim(g.banner_url), ''), ''), 2048) as group_banner_url,
        left(coalesce(nullif(btrim(g.flag), ''), ''), 32) as group_flag,
        t.expires_at,
        t.created_at,
        exists (
          select 1
          from public.group_members gm
          where gm.group_id = t.group_id
            and gm.user_id = v_uid
        ) as is_member,
        coalesce(mc.message_count, 0)::integer as message_count,
        coalesce(mc.recent_message_count, 0)::integer as recent_message_count,
        (
          coalesce(mc.message_count, 0) < v_viral_cap
          or coalesce(mc.recent_message_count, 0) > 0
        ) as viral,
        coalesce(faces.avatars, '[]'::jsonb) as participant_avatars,
        coalesce(faces.face_count, 0)::integer as participant_count,
        (
          case when exists (
            select 1 from public.group_members gm
            where gm.group_id = t.group_id and gm.user_id = v_uid
          ) then 1000 else 0 end
          + case when v_origin is not null and g.origin_country_code = v_origin then 120 else 0 end
          + case when v_here is not null and g.host_country_code = v_here then 100 else 0 end
          + case when v_dest is not null and g.host_country_code = v_dest then 140 else 0 end
          + least(80, coalesce(g.members_count, g.member_count, 0) / 25)
          + greatest(
              0,
              48 - floor(extract(epoch from (now() - coalesce(t.created_at, now()))) / 3600)::integer
            )
          -- Sparse viral term.
          + greatest(
              0,
              round(
                v_viral_max
                - (coalesce(mc.message_count, 0)::numeric * (v_viral_max / v_viral_cap))
              )
            )
          -- Conversation heat: recent messages keep an active thread viral.
          + least(
              v_convo_max,
              round(
                (v_convo_max * least(coalesce(mc.recent_message_count, 0), v_convo_recent_cap)::numeric)
                / v_convo_recent_cap
              )
            )
          + least(60, coalesce(faces.face_count, 0) * 20)
        )::numeric as score
      from public.group_topics t
      join public.community_groups g on g.id = t.group_id
      left join lateral (
        select
          count(*)::bigint as message_count,
          count(*) filter (
            where m.created_at is not null
              and m.created_at > (now() - make_interval(hours => v_convo_hours))
          )::bigint as recent_message_count
        from public.messages m
        where m.topic_id = t.id
      ) mc on true
      left join lateral (
        select
          coalesce(jsonb_agg(sub.url order by sub.rank, sub.full_name, sub.id), '[]'::jsonb) as avatars,
          count(*)::integer as face_count
        from (
          select
            nullif(btrim(p.avatar_url), '') as url,
            p.full_name,
            p.id,
            case
              when exists (
                select 1 from public.messages m
                where m.topic_id = t.id and m.user_id = p.id
              ) then 0
              else 1
            end as rank
          from public.profiles p
          where p.id <> v_uid
            and nullif(btrim(p.avatar_url), '') is not null
            and not public.users_are_blocked(v_uid, p.id)
            and exists (
              select 1 from public.user_follows uf
              where uf.follower_id = v_uid and uf.followed_id = p.id
            )
            and exists (
              select 1 from public.user_follows uf
              where uf.follower_id = p.id and uf.followed_id = v_uid
            )
            and (
              exists (
                select 1 from public.messages m
                where m.topic_id = t.id and m.user_id = p.id
              )
              or exists (
                select 1 from public.group_members gm
                where gm.group_id = t.group_id and gm.user_id = p.id
              )
            )
          order by rank, p.full_name nulls last, p.id
          limit 3
        ) sub
        where sub.url is not null
      ) faces on true
      where t.deleted_at is null
        and t.expires_at > now()
        and length(trim(t.name)) > 0
        and t.event_id is null
        and g.system_key is null
        and g.event_id is null
    ) s
    order by s.score desc, s.created_at desc nulls last, s.id
    limit v_limit
  ) q;

  return jsonb_build_object('items', coalesce(v_items, '[]'::jsonb));
end;
$$;

comment on function public.feed_group_topics(integer) is
  'Ranked live group topics: affinity + sparse viral + conversation heat (recent messages); event chats excluded.';

revoke all on function public.feed_group_topics(integer) from public, anon;
grant execute on function public.feed_group_topics(integer) to authenticated;

notify pgrst, 'reload schema';
