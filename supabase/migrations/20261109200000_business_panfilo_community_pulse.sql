-- Panfilo.ai for business: read recent public community-group chat text to guide org strategy.
-- Owner rule: community groups are public / platform-administered; Panfilo may read their message
-- text. Not DMs (pair/topic-only). Panfilo-only (business_panfilo_require); never on the Business
-- RPC allowlist. Authors are omitted; quotes are short excerpts.

create or replace function public.business_panfilo_community_pulse(
  p_org_id uuid,
  p_group_id uuid default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_panfilo_require(p_org_id);
begin
  -- Authorization only (v_role is the panfilo role bar); pulse content is platform community groups.
  if v_role is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'as_of', now(),
    'scope', case when p_group_id is null then 'active_groups' else 'one_group' end,
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id,
        'name', left(g.name, 120),
        'category', left(coalesce(g.category, ''), 60),
        -- Diaspora groups: origin = where people are from, host = where the group is.
        -- Never use the legacy member_count seed column (often thousands vs 1 real member).
        'origin_country', nullif(upper(btrim(coalesce(nullif(g.origin_country_code, ''), g.country_code, ''))), ''),
        'host_country', nullif(upper(btrim(coalesce(g.host_country_code, ''))), ''),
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
               -- Skip emoji-only / punctuation-only lines so the model does not treat them as content.
               and m2.text ~ '[[:alnum:]]'
             order by m2.created_at desc
             limit 8
          ) m
        ), '[]'::jsonb)
      ) order by (
        select count(*) from public.messages mx
         where mx.group_id = g.id and mx.created_at > now() - interval '7 days'
      ) desc, g.name)
      from (
        select cg.*
          from public.community_groups cg
         where (p_group_id is null or cg.id = p_group_id)
           and exists (
             select 1 from public.messages m0
              where m0.group_id = cg.id
                and m0.created_at > now() - interval '14 days'
                and coalesce(m0.text, '') <> ''
           )
         order by (
           select count(*) from public.messages mx
            where mx.group_id = cg.id and mx.created_at > now() - interval '7 days'
         ) desc, cg.name
         limit case when p_group_id is null then 12 else 1 end
      ) g
    ), '[]'::jsonb),
    'note', 'Public community groups only. Quotes have no author names. Not private DMs.'
  );
end;
$$;

revoke all on function public.business_panfilo_community_pulse(uuid, uuid) from public, anon;
grant execute on function public.business_panfilo_community_pulse(uuid, uuid) to authenticated;

comment on function public.business_panfilo_community_pulse(uuid, uuid) is
  'Panfilo.ai for business only: recent public community-group message excerpts for strategy. No author names; no DMs.';
