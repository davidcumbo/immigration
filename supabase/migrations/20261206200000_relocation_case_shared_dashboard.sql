-- Case page: journey fields stay private while the invite is pending; after the
-- person grants access, Business receives a live mirror of their Relocação
-- dashboard (same facts the Painel de Viagem Relocação tab shows).

-- ── Shared dashboard (linked only) — full Painel de Viagem mirror ────────────
create or replace function public.business_relocation_shared_dashboard(
  c public.organization_relocation_cases
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid;
  v_profile jsonb;
  v_tasks jsonb;
  v_documents jsonb;
  v_budget jsonb;
  v_milestones jsonb;
  v_assessment jsonb;
  v_activity jsonb;
  v_logistics jsonb;
  v_courses jsonb;
  v_notes jsonb;
  v_outputs jsonb;
  v_dependents jsonb;
  v_total integer;
  v_done integer;
begin
  if c.employee_user_id is null or c.link_status <> 'linked' then
    return null;
  end if;
  v_uid := c.employee_user_id;

  select jsonb_build_object(
    'full_name', p.full_name,
    'date_of_birth', p.date_of_birth,
    'origin_country', public.paths_resolve_country(p.origin_country),
    'destination_country', public.paths_resolve_country(p.destination_country),
    'nationality', nullif(btrim(p.nationality), ''),
    'marital_status', nullif(btrim(p.marital_status), ''),
    'number_of_dependents', p.number_of_dependents,
    'purpose', nullif(btrim(p.purpose), ''),
    'goal_type', nullif(btrim(p.goal_type), ''),
    'visa_type', nullif(btrim(p.visa_type), ''),
    'current_status', nullif(btrim(p.current_status), ''),
    'current_stage', nullif(btrim(p.current_stage), ''),
    'planning_stage', nullif(btrim(p.planning_stage), ''),
    'timeline', nullif(btrim(p.timeline), ''),
    'travel_date', p.travel_date,
    'initial_budget', p.initial_budget,
    'budget_currency', nullif(upper(btrim(coalesce(p.budget_currency, ''))), ''),
    'financial_capacity', p.financial_capacity,
    'current_country', public.paths_resolve_country(p.current_country),
    'current_city', left(nullif(btrim(p.current_city), ''), 120),
    'legal_status', nullif(btrim(p.legal_status), ''),
    'has_been_in_destination_country', p.has_been_in_destination_country,
    'education_level', nullif(btrim(p.education_level), ''),
    'field_of_study', left(nullif(btrim(p.field_of_study), ''), 160),
    'institution_name', left(nullif(btrim(p.institution_name), ''), 160),
    'graduation_year', nullif(btrim(p.graduation_year), ''),
    'current_job_title', left(nullif(btrim(p.current_job_title), ''), 120),
    'years_of_experience', p.years_of_experience,
    'professional_field', left(nullif(btrim(p.professional_field), ''), 120),
    'has_job_offer_in_destination', p.has_job_offer_in_destination,
    'monthly_income_range', nullif(btrim(p.monthly_income_range), ''),
    'savings_range', nullif(btrim(p.savings_range), ''),
    'has_sponsor', p.has_sponsor,
    'previous_visa_refusal', p.previous_visa_refusal,
    'previous_deportation', p.previous_deportation,
    'previous_illegal_entry', p.previous_illegal_entry,
    'has_valid_visa', p.has_valid_visa,
    'risk_level', nullif(btrim(p.risk_level), ''),
    'updated_at', p.updated_at
  ) into v_profile
  from public.journey_profiles p
  where p.id = v_uid;

  select count(*), count(*) filter (where t.status = 'done') into v_total, v_done
    from public.journey_tasks t where t.user_id = v_uid;
  select jsonb_build_object(
    'total', v_total,
    'done', v_done,
    'todo', count(*) filter (where t.status = 'todo'),
    'in_progress', count(*) filter (where t.status = 'in_progress'),
    'blocked', count(*) filter (where t.status = 'blocked'),
    'overdue', count(*) filter (where t.status <> 'done' and t.due_date is not null and t.due_date < current_date),
    'progress_percent', case when v_total = 0 then 0 else round(100.0 * v_done / v_total) end,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'title', left(n.title, 160), 'status', n.status, 'priority', n.priority,
        'due_date', n.due_date, 'stage', n.stage, 'category', n.category, 'source', n.source
      ) order by n.ord)
      from (
        select x.*, row_number() over (
          order by case when x.status = 'done' then 1 else 0 end,
                   case x.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
                   x.due_date nulls last, x.sort_order, x.created_at
        ) as ord
        from public.journey_tasks x where x.user_id = v_uid
      ) n where n.ord <= 80
    ), '[]'::jsonb)
  ) into v_tasks from public.journey_tasks t where t.user_id = v_uid;
  v_tasks := coalesce(v_tasks, jsonb_build_object(
    'total', 0, 'done', 0, 'todo', 0, 'in_progress', 0, 'blocked', 0, 'overdue', 0,
    'progress_percent', 0, 'items', '[]'::jsonb
  ));

  select jsonb_build_object(
    'total', count(*),
    'uploaded', count(*) filter (where d.storage_key is not null or d.image_url is not null),
    'approved', count(*) filter (where d.status = 'approved' or d.is_completed is true),
    'needs_correction', count(*) filter (where d.status in ('needs_correction', 'rejected')),
    'pending', count(*) filter (
      where d.is_completed is not true
        and coalesce(d.status, 'pending') not in ('approved', 'needs_correction', 'rejected')
    ),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id,
        'title', left(n.title, 160),
        'description', left(nullif(btrim(n.description), ''), 400),
        'level', n.level,
        'status', coalesce(n.status, 'pending'),
        'uploaded', n.storage_key is not null or n.image_url is not null,
        'ai_verified', n.ai_verified,
        'is_pinned', coalesce(n.is_pinned, false),
        'is_completed', coalesce(n.is_completed, false),
        'ai_feedback', left(nullif(btrim(n.ai_feedback), ''), 600)
      ) order by n.level, n.created_at)
      from (
        select x.* from public.journey_documents x
         where x.user_id = v_uid
         order by x.level, x.created_at
         limit 80
      ) n
    ), '[]'::jsonb)
  ) into v_documents from public.journey_documents d where d.user_id = v_uid;

  select jsonb_build_object(
    'items', (select count(*) from public.journey_budget_items b where b.user_id = v_uid),
    'planned', coalesce((
      select jsonb_agg(jsonb_build_object('currency', s.currency, 'total', s.total) order by s.total desc)
      from (
        select b.currency, sum(b.planned_amount) as total
          from public.journey_budget_items b where b.user_id = v_uid
         group by b.currency
      ) s
    ), '[]'::jsonb),
    'spent', coalesce((
      select jsonb_agg(jsonb_build_object('currency', s.currency, 'total', s.total) order by s.total desc)
      from (
        select coalesce(e.currency, 'EUR') as currency, sum(e.amount) as total
          from public.journey_expenses e where e.user_id = v_uid
         group by coalesce(e.currency, 'EUR')
      ) s
    ), '[]'::jsonb),
    'by_category', coalesce((
      select jsonb_agg(jsonb_build_object('category', s.category, 'currency', s.currency, 'total', s.total) order by s.total desc)
      from (
        select b.category, b.currency, sum(b.planned_amount) as total
          from public.journey_budget_items b where b.user_id = v_uid
         group by b.category, b.currency
      ) s
    ), '[]'::jsonb),
    'planned_items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'label', left(b.label, 160), 'category', b.category,
        'planned_amount', b.planned_amount, 'currency', b.currency, 'stage', b.stage
      ) order by b.created_at)
      from (
        select x.* from public.journey_budget_items x where x.user_id = v_uid
         order by x.created_at limit 60
      ) b
    ), '[]'::jsonb),
    'expenses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'description', left(e.description, 160), 'category', e.category,
        'amount', e.amount, 'currency', coalesce(e.currency, 'EUR'), 'date', e.date
      ) order by e.date desc nulls last, e.created_at desc)
      from (
        select x.* from public.journey_expenses x where x.user_id = v_uid
         order by x.date desc nulls last, x.created_at desc limit 60
      ) e
    ), '[]'::jsonb)
  ) into v_budget;

  select jsonb_build_object(
    'reached', count(*) filter (where m.reached_at is not null),
    'total', count(*),
    'upcoming', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'title', left(n.title, 160), 'stage', n.stage,
        'target_date', n.target_date, 'reached_at', n.reached_at,
        'description', left(nullif(btrim(n.description), ''), 300)
      ) order by n.target_date nulls last, n.created_at)
      from (
        select x.* from public.journey_milestones x
         where x.user_id = v_uid and x.reached_at is null
         order by x.target_date nulls last, x.created_at
         limit 20
      ) n
    ), '[]'::jsonb),
    'reached_items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'title', left(n.title, 160), 'stage', n.stage,
        'target_date', n.target_date, 'reached_at', n.reached_at
      ) order by n.reached_at desc nulls last)
      from (
        select x.* from public.journey_milestones x
         where x.user_id = v_uid and x.reached_at is not null
         order by x.reached_at desc nulls last
         limit 20
      ) n
    ), '[]'::jsonb)
  ) into v_milestones from public.journey_milestones m where m.user_id = v_uid;

  select jsonb_build_object(
    'packing', jsonb_build_object(
      'total', (select count(*) from public.journey_packing_list p where p.user_id = v_uid),
      'packed', (select count(*) from public.journey_packing_list p where p.user_id = v_uid and p.is_packed is true),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id, 'item', left(p.item, 160), 'category', p.category, 'is_packed', coalesce(p.is_packed, false)
        ) order by p.created_at)
        from (
          select x.* from public.journey_packing_list x where x.user_id = v_uid
           order by x.created_at limit 80
        ) p
      ), '[]'::jsonb)
    ),
    'arrival', jsonb_build_object(
      'total', (select count(*) from public.journey_arrival_checklist a where a.user_id = v_uid),
      'done', (select count(*) from public.journey_arrival_checklist a where a.user_id = v_uid and a.is_completed is true),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', a.id, 'step', left(a.step, 200), 'is_completed', coalesce(a.is_completed, false)
        ) order by a.created_at)
        from (
          select x.* from public.journey_arrival_checklist x where x.user_id = v_uid
           order by x.created_at limit 80
        ) a
      ), '[]'::jsonb)
    ),
    'contacts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c2.id, 'name', left(c2.name, 120), 'phone', left(c2.phone, 40), 'type', c2.type
      ) order by c2.created_at)
      from (
        select x.* from public.journey_emergency_contacts x where x.user_id = v_uid
         order by x.created_at limit 40
      ) c2
    ), '[]'::jsonb)
  ) into v_logistics;

  select coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c3.id, 'name', left(c3.name, 160), 'institution', left(c3.institution, 160),
      'status', c3.status, 'start_date', c3.start_date, 'end_date', c3.end_date
    ) order by c3.created_at)
    from (
      select x.* from public.journey_courses x where x.user_id = v_uid
       order by x.created_at limit 40
    ) c3
  ), '[]'::jsonb) into v_courses;

  select jsonb_build_object(
    'content', left(nullif(btrim(n.content), ''), 4000),
    'updated_at', n.updated_at
  ) into v_notes
  from public.journey_notes n where n.user_id = v_uid;

  select jsonb_build_object(
    'discovery_plan', left(nullif(btrim(o.discovery_plan), ''), 8000),
    'situation_analysis', left(nullif(btrim(o.situation_analysis), ''), 8000),
    'interview_prep_content', left(nullif(btrim(o.interview_prep_content), ''), 8000),
    'discovery_completed_at', o.discovery_completed_at,
    'updated_at', o.updated_at
  ) into v_outputs
  from public.journey_ai_outputs o where o.user_id = v_uid;

  select coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'label', left(d.label, 120), 'relationship', d.relationship,
      'age_band', d.age_band, 'needs_visa', d.needs_visa, 'needs_school', d.needs_school,
      'notes', left(nullif(btrim(d.notes), ''), 300)
    ) order by d.created_at)
    from (
      select x.* from public.journey_dependents x where x.user_id = v_uid
       order by x.created_at limit 40
    ) d
  ), '[]'::jsonb) into v_dependents;

  select jsonb_build_object(
    'id', a.id,
    'destination_country', a.destination_country,
    'destination_code', a.destination_code,
    'created_at', a.created_at,
    'summary', left(a.summary, 800),
    'pathways', (select count(*) from public.immigration_assessment_pathways p where p.assessment_id = a.id),
    'top', (
      select jsonb_build_object('name', p.name, 'eligibility', p.eligibility)
        from public.immigration_assessment_pathways p
       where p.assessment_id = a.id
       order by p.rank
       limit 1
    ),
    'pathway_list', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', left(p.name, 160), 'eligibility', left(p.eligibility, 80), 'rank', p.rank
      ) order by p.rank)
      from (
        select x.* from public.immigration_assessment_pathways x
         where x.assessment_id = a.id
         order by x.rank limit 12
      ) p
    ), '[]'::jsonb)
  ) into v_assessment
  from public.immigration_assessments a
  where a.user_id = v_uid
  order by a.created_at desc
  limit 1;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'actor', e.actor, 'action', e.action, 'entity', e.entity,
    'entity_id', e.entity_id,
    'title', left(coalesce(e.details ->> 'title', e.details ->> 'label', e.action), 160),
    'created_at', e.created_at
  ) order by e.created_at desc), '[]'::jsonb)
    into v_activity
    from (
      select x.* from public.journey_audit_events x
       where x.user_id = v_uid
       order by x.created_at desc
       limit 30
    ) e;

  return jsonb_build_object(
    'generated_at', now(),
    'profile', v_profile,
    'tasks', v_tasks,
    'documents', coalesce(v_documents, jsonb_build_object(
      'total', 0, 'uploaded', 0, 'approved', 0, 'needs_correction', 0, 'pending', 0, 'items', '[]'::jsonb
    )),
    'budget', v_budget,
    'milestones', coalesce(v_milestones, jsonb_build_object(
      'reached', 0, 'total', 0, 'upcoming', '[]'::jsonb, 'reached_items', '[]'::jsonb
    )),
    'logistics', v_logistics,
    'courses', coalesce(v_courses, '[]'::jsonb),
    'notes', v_notes,
    'plan_outputs', v_outputs,
    'dependents', coalesce(v_dependents, '[]'::jsonb),
    'assessment', v_assessment,
    'activity', coalesce(v_activity, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.business_relocation_shared_dashboard(public.organization_relocation_cases) from public, anon, authenticated;

-- get_case: attach shared_dashboard (null while invited / none).
create or replace function public.business_relocation_get_case(p_org_id uuid, p_case_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_case public.organization_relocation_cases%rowtype;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.read');
  select * into v_case from public.organization_relocation_cases c where c.id = p_case_id and c.organization_id = p_org_id;
  if v_case.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_case.link_status = 'linked' then
    perform public.business_relocation_sync_visible_fields_from_journey(v_case.id);
    select * into v_case from public.organization_relocation_cases c where c.id = p_case_id and c.organization_id = p_org_id;
  end if;
  return public.business_relocation_case_json(v_case, true) || jsonb_build_object(
    'tasks', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'status', t.status, 'due_date', t.due_date, 'sort_order', t.sort_order,
        'assignee', (select jsonb_build_object('id', p.id, 'name', p.full_name) from public.profiles p where p.id = t.assignee_user_id),
        'completed_at', t.completed_at, 'created_at', t.created_at)
        order by case t.status when 'done' then 1 else 0 end, t.sort_order, t.created_at)
      from public.organization_relocation_tasks t where t.case_id = v_case.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'kind', e.kind, 'from_value', e.from_value, 'to_value', e.to_value, 'note', e.note, 'actor_kind', e.actor_kind,
        'actor_name', (select p.full_name from public.profiles p where p.id = e.actor_id), 'created_at', e.created_at)
        order by e.id desc)
      from (select * from public.organization_relocation_events e2 where e2.case_id = v_case.id order by e2.id desc limit 100) e), '[]'::jsonb),
    'employee_progress', public.business_relocation_employee_progress(v_case),
    'linked_plan', public.business_relocation_linked_plan(v_case),
    'shared_dashboard', public.business_relocation_shared_dashboard(v_case)
  );
end;
$$;

revoke all on function public.business_relocation_get_case(uuid, uuid) from public, anon;
grant execute on function public.business_relocation_get_case(uuid, uuid) to authenticated;

-- open_from_person: public profile name only. Journey fields stay private until accept.
create or replace function public.business_relocation_open_from_person(
  p_org_id uuid,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid;
  v_username text;
  v_name text;
  v_case_id uuid;
  v_org_name text;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.manage');
  perform public.business_relocation_invite_guard(p_org_id, p_user_id, true);

  select p.id, lower(p.username),
         coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.username), ''))
    into v_user, v_username, v_name
    from public.profiles p
   where p.id = p_user_id
     and not coalesce(p.is_banned, false)
     and coalesce(p.status, 'active') = 'active';
  if v_user is null then
    raise exception 'business: no HIMMIH account with that username' using errcode = 'P0002';
  end if;

  if v_name is null or char_length(v_name) < 2
     or (v_name ~* '(https?://|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})') then
    v_name := coalesce(nullif(v_username, ''), 'Member');
  end if;
  v_name := left(v_name, 120);

  insert into public.organization_relocation_cases (
    organization_id, employee_name, role_title, origin_country, destination_country, destination_city,
    target_date, employee_user_id, link_status, invited_at, created_by
  ) values (
    p_org_id, v_name, null, null, null, null,
    null, v_user, 'invited', now(), auth.uid()
  )
  returning id into v_case_id;

  perform public.business_relocation_event(v_case_id, p_org_id, 'created', null, '');
  perform public.business_relocation_event(v_case_id, p_org_id, 'invited', null, coalesce(v_username, v_user::text));
  perform public.business_audit(
    'relocation.case_created', p_org_id, 'relocation_case', v_case_id,
    jsonb_build_object('via', 'open_from_person', 'user_id', v_user)
  );
  perform public.business_audit(
    'relocation.employee_invited', p_org_id, 'relocation_case', v_case_id,
    jsonb_build_object('user_id', v_user)
  );

  select left(o.name, 120) into v_org_name from public.organizations o where o.id = p_org_id;
  perform public.business_relocation_notify(
    v_user,
    coalesce(v_org_name, 'Organization') || ' quer acompanhar a tua relocação',
    'A organização ' || coalesce(v_org_name, '') || ' convidou-te a partilhar o Painel de Viagem (Relocação). Nada é partilhado até aceitares; podes recusar ou revogar quando quiseres.',
    '/relocation',
    'relocation-invite:' || v_case_id::text || ':' || gen_random_uuid()::text
  );

  return public.business_relocation_get_case(p_org_id, v_case_id);
end;
$$;

revoke all on function public.business_relocation_open_from_person(uuid, uuid) from public, anon;
grant execute on function public.business_relocation_open_from_person(uuid, uuid) to authenticated;

-- Same consent copy on invite-to-existing-case.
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
begin
  perform public.business_relocation_require(p_org_id, 'relocation.manage');

  if left(v_username, 1) = '@' then
    v_username := substr(v_username, 2);
  end if;

  if p_user_id is not null then
    select p.id, lower(p.username)
      into v_user, v_username
      from public.profiles p
     where p.id = p_user_id
       and not coalesce(p.is_banned, false)
       and coalesce(p.status, 'active') = 'active';
    if v_user is null then
      raise exception 'business: no HIMMIH account with that username' using errcode = 'P0002';
    end if;
  else
    if v_username !~ '^[a-z0-9_.]{2,40}$' then
      raise exception 'business: enter a HIMMIH username' using errcode = '22023';
    end if;
    select p.id into v_user
      from public.profiles p
     where lower(p.username) = v_username
       and not coalesce(p.is_banned, false)
       and coalesce(p.status, 'active') = 'active';
    if v_user is null then
      raise exception 'business: no HIMMIH account with that username' using errcode = 'P0002';
    end if;
  end if;

  perform public.business_relocation_invite_guard(p_org_id, v_user, false);

  select * into v_case
    from public.organization_relocation_cases c
   where c.id = p_case_id and c.organization_id = p_org_id
   for update;
  if v_case.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_case.status = 'closed' then
    raise exception 'business: this case is closed' using errcode = '22023';
  end if;
  if v_case.link_status in ('invited', 'linked') then
    raise exception 'business: this case is already linked to a HIMMIH account' using errcode = '22023';
  end if;

  select left(o.name, 120) into v_org_name from public.organizations o where o.id = p_org_id;

  update public.organization_relocation_cases
     set employee_user_id = v_user,
         link_status = 'invited',
         invited_at = now(),
         linked_at = null,
         updated_at = now()
   where id = v_case.id;

  perform public.business_relocation_event(
    v_case.id, p_org_id, 'invited', null, coalesce(nullif(v_username, ''), v_user::text)
  );
  perform public.business_relocation_notify(
    v_user,
    coalesce(v_org_name, 'Organization') || ' quer acompanhar a tua relocação',
    'A organização ' || coalesce(v_org_name, '') || ' convidou-te a partilhar o Painel de Viagem (Relocação). Nada é partilhado até aceitares; podes recusar ou revogar quando quiseres.',
    '/relocation',
    'relocation-invite:' || v_case.id::text || ':' || gen_random_uuid()::text
  );
  perform public.business_audit(
    'relocation.employee_invited',
    p_org_id,
    'relocation_case',
    v_case.id,
    jsonb_build_object('user_id', v_user)
  );
  return public.business_relocation_get_case(p_org_id, v_case.id);
end;
$$;

revoke all on function public.business_relocation_invite_employee(uuid, uuid, text, uuid) from public, anon;
grant execute on function public.business_relocation_invite_employee(uuid, uuid, text, uuid) to authenticated;
