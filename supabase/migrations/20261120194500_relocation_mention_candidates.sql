-- Advocacia @ picker like social comments: load org companions once, filter locally.
-- Invite by user id so email-ish profile.username rows still link.

create or replace function public.business_relocation_mention_candidates(
  p_org_id uuid,
  p_limit integer default 80
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 80), 1), 120);
  v_uid uuid := auth.uid();
begin
  perform public.business_relocation_require(p_org_id, 'relocation.manage');

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', x.id,
      'username', x.username,
      'full_name', x.full_name,
      'avatar_url', x.avatar_url,
      'relation', x.relation
    ) order by x.rel_rank, lower(x.username))
    from (
      select *
        from (
          -- People who accompany THIS organization (primary — like the accompany graph in comments).
          select
            p.id,
            p.username,
            p.full_name,
            p.avatar_url,
            'org'::text as relation,
            0 as rel_rank
          from public.organization_followers ofw
          join public.profiles p on p.id = ofw.user_id
          where ofw.organization_id = p_org_id
            and coalesce(p.status, 'active') = 'active'
            and not coalesce(p.is_banned, false)
            and p.username is not null
            and btrim(p.username) <> ''
            and (v_uid is null or p.id <> v_uid)

          union all

          -- Staff caller's accompany neighbours (either direction), when not already an org companion.
          select
            p.id,
            p.username,
            p.full_name,
            p.avatar_url,
            case
              when exists (
                     select 1 from public.user_follows a
                      where a.follower_id = v_uid and a.followed_id = p.id
                   )
               and exists (
                     select 1 from public.user_follows b
                      where b.follower_id = p.id and b.followed_id = v_uid
                   )
                then 'mutual'
              else 'you'
            end as relation,
            1 as rel_rank
          from public.profiles p
          where v_uid is not null
            and p.id <> v_uid
            and coalesce(p.status, 'active') = 'active'
            and not coalesce(p.is_banned, false)
            and p.username is not null
            and btrim(p.username) <> ''
            and (
              exists (select 1 from public.user_follows f where f.follower_id = v_uid and f.followed_id = p.id)
              or exists (select 1 from public.user_follows f where f.follower_id = p.id and f.followed_id = v_uid)
            )
            and not exists (
              select 1 from public.organization_followers ofw
               where ofw.organization_id = p_org_id and ofw.user_id = p.id
            )
        ) y
       order by y.rel_rank, lower(y.username)
       limit v_limit
    ) x
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.business_relocation_mention_candidates(uuid, integer) from public, anon;
grant execute on function public.business_relocation_mention_candidates(uuid, integer) to authenticated;

-- Invite by profile id (picker always has id). Username kept as optional fallback.
drop function if exists public.business_relocation_invite_employee(uuid, uuid, text);

create or replace function public.business_relocation_invite_employee(
  p_org_id uuid,
  p_case_id uuid,
  p_username text default null,
  p_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_case public.organization_relocation_cases%rowtype;
  v_username text := lower(btrim(coalesce(p_username, '')));
  v_user uuid;
  v_org_name text;
  v_label text;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.manage');

  if p_user_id is not null then
    select p.id, p.username into v_user, v_label
      from public.profiles p
     where p.id = p_user_id
       and not coalesce(p.is_banned, false)
       and coalesce(p.status, 'active') = 'active';
  elsif v_username ~ '^[a-z0-9_.]{2,40}$' then
    select p.id, p.username into v_user, v_label
      from public.profiles p
     where lower(p.username) = v_username
       and not coalesce(p.is_banned, false)
       and coalesce(p.status, 'active') = 'active';
  else
    raise exception 'business: enter a HIMMIH username' using errcode = '22023';
  end if;

  if v_user is null then
    raise exception 'business: no HIMMIH account with that username' using errcode = 'P0002';
  end if;

  select * into v_case from public.organization_relocation_cases c
   where c.id = p_case_id and c.organization_id = p_org_id for update;
  if v_case.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_case.status = 'closed' then
    raise exception 'business: this case is closed' using errcode = '22023';
  end if;
  if v_case.link_status in ('invited', 'linked') then
    raise exception 'business: this case is already linked to a HIMMIH account' using errcode = '22023';
  end if;

  select o.name into v_org_name from public.organizations o where o.id = p_org_id;

  update public.organization_relocation_cases
     set employee_user_id = v_user, link_status = 'invited', invited_at = now(), linked_at = null, updated_at = now()
   where id = v_case.id;
  perform public.business_relocation_event(v_case.id, p_org_id, 'invited', null, coalesce(v_label, v_user::text));
  perform public.business_relocation_notify(
    v_user,
    v_org_name || ' quer acompanhar a tua relocação',
    'A organização ' || v_org_name || ' convidou-te a partilhar o progresso do teu plano (etapa e tarefas concluídas). Nada é partilhado até aceitares; podes recusar ou revogar quando quiseres.',
    '/relocation',
    'relocation-invite:' || v_case.id::text || ':' || gen_random_uuid()::text);
  perform public.business_audit('relocation.employee_invited', p_org_id, 'relocation_case', v_case.id, jsonb_build_object('user_id', v_user));
  return public.business_relocation_get_case(p_org_id, v_case.id);
end;
$$;

revoke all on function public.business_relocation_invite_employee(uuid, uuid, text, uuid) from public, anon;
grant execute on function public.business_relocation_invite_employee(uuid, uuid, text, uuid) to authenticated;
