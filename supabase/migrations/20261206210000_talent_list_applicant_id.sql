-- Conexões needs the HIMMIH user id of hired candidates to open a Painel de Viagem invite.

create or replace function public.business_talent_list_applications(p_org_id uuid, p_job_id uuid default null, p_stage text default null)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_talent_require(p_org_id, 'talent.read');
  return coalesce((
    select jsonb_agg(x.item order by x.created_at desc)
    from (
      select a.created_at, jsonb_build_object(
        'id', a.id, 'stage', a.stage, 'created_at', a.created_at, 'stage_changed_at', a.stage_changed_at,
        'applicant_id', a.applicant_id,
        'job', jsonb_build_object('id', j.id, 'title', j.title),
        'candidate', jsonb_build_object(
          'id', p.id,
          'full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url,
          'current_city', p.current_city, 'country', p.country, 'profession', p.profession
        ),
        'has_cv', a.cv_key is not null
      ) as item
      from public.talent_applications a
      join public.talent_jobs j on j.id = a.job_id
      left join public.profiles p on p.id = a.applicant_id
      where a.organization_id = p_org_id
        and (p_job_id is null or a.job_id = p_job_id)
        and (p_stage is null or a.stage = p_stage)
      order by a.created_at desc
      limit 500
    ) x
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.business_talent_list_applications(uuid, uuid, text) from public, anon;
grant execute on function public.business_talent_list_applications(uuid, uuid, text) to authenticated;

create or replace function public.business_talent_get_application(p_org_id uuid, p_application_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_talent_require(p_org_id, 'talent.read');
  v_app public.talent_applications%rowtype;
begin
  select * into v_app from public.talent_applications a where a.id = p_application_id and a.organization_id = p_org_id;
  if v_app.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'id', v_app.id, 'stage', v_app.stage, 'created_at', v_app.created_at, 'stage_changed_at', v_app.stage_changed_at,
    'applicant_id', v_app.applicant_id,
    'cover_letter', v_app.cover_letter, 'has_cv', v_app.cv_key is not null,
    'job', (select jsonb_build_object('id', j.id, 'title', j.title, 'status', j.status) from public.talent_jobs j where j.id = v_app.job_id),
    'candidate', (select jsonb_build_object(
      'id', p.id,
      'full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url,
      'current_city', p.current_city, 'country', p.country, 'profession', p.profession,
      'spoken_languages', p.spoken_languages)
      from public.profiles p where p.id = v_app.applicant_id),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'from_stage', e.from_stage, 'to_stage', e.to_stage,
                                                            'actor_kind', e.actor_kind, 'created_at', e.created_at,
                                                            'actor_name', case when e.actor_kind = 'member' then (select p.full_name from public.profiles p where p.id = e.actor_id) end)
                                         order by e.id desc)
                        from public.talent_application_events e where e.application_id = v_app.id), '[]'::jsonb),
    'notes', case when public.business_role_allows(v_role, 'talent.review') then coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'body', n.body, 'created_at', n.created_at,
                                          'author_name', (select p.full_name from public.profiles p where p.id = n.author_id),
                                          'is_mine', n.author_id = auth.uid()) order by n.created_at desc)
      from public.talent_notes n where n.application_id = v_app.id), '[]'::jsonb) else '[]'::jsonb end,
    'interviews', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'scheduled_at', i.scheduled_at, 'duration_minutes', i.duration_minutes,
                                                                'mode', i.mode, 'details', i.details, 'status', i.status) order by i.scheduled_at)
                            from public.talent_interviews i where i.application_id = v_app.id), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.business_talent_get_application(uuid, uuid) from public, anon;
grant execute on function public.business_talent_get_application(uuid, uuid) to authenticated;
