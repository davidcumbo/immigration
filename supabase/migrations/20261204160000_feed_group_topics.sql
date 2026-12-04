-- Live group topics for the Home Feed, ranked for the viewer.
-- Primary order follows the existing affinity mix (member groups, then origin /
-- host / destination). Sparse threads get an extra platform-wide viral boost
-- (few messages → many people can still jump in) that fades as the chat fills.
-- Constants mirror src/lib/groupTopicViral.ts.

create index if not exists messages_topic_id_idx
  on public.messages (topic_id)
  where topic_id is not null;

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
      s.expires_at,
      s.created_at,
      s.is_member,
      s.message_count,
      s.viral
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
        t.expires_at,
        t.created_at,
        exists (
          select 1
          from public.group_members gm
          where gm.group_id = t.group_id
            and gm.user_id = v_uid
        ) as is_member,
        coalesce(mc.message_count, 0)::integer as message_count,
        (coalesce(mc.message_count, 0) < v_viral_cap) as viral,
        (
          -- Existing priority: own groups first, then affinity, size, recency.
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
          -- Platform viral term: few messages → push to every viewer; fades as people write.
          + greatest(
              0,
              round(
                v_viral_max
                - (coalesce(mc.message_count, 0)::numeric * (v_viral_max / v_viral_cap))
              )
            )
        )::numeric as score
      from public.group_topics t
      join public.community_groups g on g.id = t.group_id
      left join lateral (
        select count(*)::bigint as message_count
        from public.messages m
        where m.topic_id = t.id
      ) mc on true
      where t.deleted_at is null
        and t.expires_at > now()
        and length(trim(t.name)) > 0
    ) s
    order by s.score desc, s.created_at desc nulls last, s.id
    limit v_limit
  ) q;

  return jsonb_build_object('items', coalesce(v_items, '[]'::jsonb));
end;
$$;

comment on function public.feed_group_topics(integer) is
  'Ranked live group topics for the Home Feed: existing affinity first, plus a sparse-message viral boost so quiet themes reach the whole platform.';

revoke all on function public.feed_group_topics(integer) from public, anon;
grant execute on function public.feed_group_topics(integer) to authenticated;

notify pgrst, 'reload schema';
