-- Community pulse listed only groups with a message in the last 14 days, so Panfilo.ai
-- reported "1 group" while the platform has hundreds. Strategy needs the catalogue: every
-- public community group (live member_count), with recent excerpts only when they exist.

drop function if exists public.business_panfilo_community_pulse(uuid, uuid);

create or replace function public.business_panfilo_community_pulse(
  p_org_id uuid,
  p_group_id uuid default null,
  p_host_country text default null,
  p_origin_country text default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_panfilo_require(p_org_id);
  v_host text := nullif(upper(btrim(coalesce(p_host_country, ''))), '');
  v_origin text := nullif(upper(btrim(coalesce(p_origin_country, ''))), '');
  v_total int;
begin
  if v_role is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;

  if v_host is not null and v_host !~ '^[A-Z]{2}$' then
    raise exception 'business: host_country must be ISO alpha-2' using errcode = '22023';
  end if;
  if v_origin is not null and v_origin !~ '^[A-Z]{2}$' then
    raise exception 'business: origin_country must be ISO alpha-2' using errcode = '22023';
  end if;

  select count(*)::int into v_total
    from public.community_groups cg
   where (p_group_id is null or cg.id = p_group_id)
     and (v_host is null or upper(btrim(coalesce(cg.host_country_code, ''))) = v_host)
     and (
       v_origin is null
       or upper(btrim(coalesce(nullif(cg.origin_country_code, ''), cg.country_code, ''))) = v_origin
     );

  return jsonb_build_object(
    'as_of', now(),
    'scope', case
      when p_group_id is not null then 'one_group'
      when v_host is not null or v_origin is not null then 'filtered_groups'
      else 'all_groups'
    end,
    'total_groups', v_total,
    'returned', least(v_total, case when p_group_id is null then 40 else 1 end),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id,
        'name', left(g.name, 120),
        'category', left(coalesce(g.category, ''), 60),
        'origin_country', nullif(upper(btrim(coalesce(nullif(g.origin_country_code, ''), g.country_code, ''))), ''),
        'host_country', nullif(upper(btrim(coalesce(g.host_country_code, ''))), ''),
        -- Live membership only — never the legacy member_count seed column.
        'member_count', coalesce(g.members_count, (select count(*)::int from public.group_members gm where gm.group_id = g.id), 0),
        'messages_7d', (
          select count(*)::int from public.messages m
          where m.group_id = g.id
            and m.created_at > now() - interval '7 days'
            and coalesce(m.text, '') <> ''
        ),
        'sample_quotes', coalesce((
          select jsonb_agg(jsonb_build_object(
            'excerpt', left(regexp_replace(btrim(m.text), E'\\s+', ' ', 'g'), 160),
            'at', m.created_at
          ) order by m.created_at desc)
          from (
            select m2.text, m2.created_at
              from public.messages m2
             where m2.group_id = g.id
               and coalesce(m2.text, '') <> ''
               and m2.created_at > now() - interval '14 days'
               and m2.text ~ '[[:alnum:]]'
             order by m2.created_at desc
             limit 8
          ) m
        ), '[]'::jsonb)
      ) order by coalesce(g.members_count, 0) desc, (
        select count(*) from public.messages mx
         where mx.group_id = g.id and mx.created_at > now() - interval '7 days'
      ) desc, g.name)
      from (
        select cg.*
          from public.community_groups cg
         where (p_group_id is null or cg.id = p_group_id)
           and (v_host is null or upper(btrim(coalesce(cg.host_country_code, ''))) = v_host)
           and (
             v_origin is null
             or upper(btrim(coalesce(nullif(cg.origin_country_code, ''), cg.country_code, ''))) = v_origin
           )
         order by coalesce(cg.members_count, 0) desc, (
           select count(*) from public.messages mx
            where mx.group_id = cg.id and mx.created_at > now() - interval '7 days'
         ) desc, cg.name
         limit case when p_group_id is null then 40 else 1 end
      ) g
    ), '[]'::jsonb),
    'note', 'All public community groups (not only those with recent chat). total_groups is the full match; groups is the top slice by live members then recent activity. Excerpts are for analysis only — never quote to the member. Not private DMs. No 20-member floor here (that belongs to audience insights).'
  );
end;
$$;

revoke all on function public.business_panfilo_community_pulse(uuid, uuid, text, text) from public, anon;
grant execute on function public.business_panfilo_community_pulse(uuid, uuid, text, text) to authenticated;

comment on function public.business_panfilo_community_pulse(uuid, uuid, text, text) is
  'Panfilo.ai for business only: public community groups for strategy (catalogue + optional recent excerpts). No author names; no DMs.';
