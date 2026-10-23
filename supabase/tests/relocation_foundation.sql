-- Immitrip relocation foundation — the action plan stays compatible with the journey page, every
-- new row is the member's own, the assessment can only be recorded with the Worker's signature
-- and keeps costs and timelines only with a real source, entitlements come from real rows.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_relocation_db_tests.sh).

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', 'aal1')::text, true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.expect_error(p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED_ERROR_MISSING /%/ for: %', p_pattern, p_sql;
exception when others then
  if sqlerrm like 'EXPECTED_ERROR_MISSING%' then raise; end if;
  if sqlerrm !~* p_pattern then raise exception 'WRONG ERROR for: %  got "%" wanted /%/', p_sql, sqlerrm, p_pattern; end if;
end $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
/** The signature the Worker computes: HMAC-SHA256 over 'immitrip-assessment-v1'|user|issued_ms|json. */
create function pg_temp.sign(p_user uuid, p_ms bigint, p_json text) returns text language sql security definer as $$
  select encode(extensions.hmac(
    convert_to(concat_ws('|', 'immitrip-assessment-v1', p_user::text, p_ms::text, p_json), 'UTF8'),
    convert_to((select decrypted_secret from vault.decrypted_secrets where name = 'journey_ai_review_signing_key'), 'UTF8'),
    'sha256'), 'hex');
$$;
create function pg_temp.now_ms() returns bigint language sql as $$ select (extract(epoch from clock_timestamp()) * 1000)::bigint $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- A, B: two members. S: staff (profile role admin).
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'B', 'S'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@relocation-test.invalid');
    insert into public.profiles (id, full_name, role) values (v, 'User ' || n, case when n = 'S' then 'admin' else 'user' end);
  end loop;
end $$;

-- ───────────────────────────── 1. journey_tasks stays compatible with the journey page ──────────
select pg_temp.act('A'); set local role authenticated;
-- The page's insert: title and is_completed only.
insert into public.journey_tasks (user_id, title, is_completed) values (pg_temp.id('A'), 'Pedir o passaporte', false);
select pg_temp.check((select status = 'todo' and completed_at is null from public.journey_tasks where title = 'Pedir o passaporte'), 'page insert → status todo');
-- The page's toggle.
update public.journey_tasks set is_completed = true where title = 'Pedir o passaporte';
select pg_temp.check((select status = 'done' and completed_at is not null from public.journey_tasks where title = 'Pedir o passaporte'), 'is_completed true → done with completed_at');
update public.journey_tasks set is_completed = false where title = 'Pedir o passaporte';
select pg_temp.check((select status = 'todo' and completed_at is null from public.journey_tasks where title = 'Pedir o passaporte'), 'is_completed false → todo again');
-- The tools' write: status only.
update public.journey_tasks set status = 'in_progress' where title = 'Pedir o passaporte';
select pg_temp.check((select is_completed = false from public.journey_tasks where title = 'Pedir o passaporte'), 'status in_progress → not completed');
update public.journey_tasks set status = 'done' where title = 'Pedir o passaporte';
select pg_temp.check((select is_completed = true from public.journey_tasks where title = 'Pedir o passaporte'), 'status done → completed');
insert into public.journey_tasks (user_id, title, status) values (pg_temp.id('A'), 'Traduzir diplomas', 'done');
select pg_temp.check((select is_completed = true from public.journey_tasks where title = 'Traduzir diplomas'), 'insert with status done → completed');
select pg_temp.expect_error($$ insert into public.journey_tasks (user_id, title, status) values (pg_temp.id('A'), 'x', 'maybe') $$, 'journey_tasks_status_check');
select pg_temp.expect_error($$ insert into public.journey_tasks (user_id, title, stage) values (pg_temp.id('A'), 'x', 'landing') $$, 'journey_tasks_stage_check');
reset role;

-- ───────────────────────────── 2. The validated, audited writes ───────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select set_config('test.T1', (public.journey_task_upsert('{"title": "Marcar consulta no consulado", "priority": "high", "stage": "apply_visa", "category": "legal", "due_date": "2027-01-15"}'::jsonb, 'panfilo') ->> 'id'), false);
select pg_temp.check((select source = 'panfilo' and priority = 'high' and stage = 'apply_visa' and due_date = '2027-01-15' from public.journey_tasks where id = pg_temp.id('T1')), 'task created by Panfilo keeps its origin');
select pg_temp.check((select count(*) = 1 from public.journey_audit_events where entity_id = pg_temp.id('T1') and action = 'task.created' and actor = 'panfilo'), 'the creation is audited');
select public.journey_task_upsert(jsonb_build_object('id', pg_temp.id('T1'), 'status', 'done'), 'member');
select pg_temp.check((select is_completed = true and status = 'done' from public.journey_tasks where id = pg_temp.id('T1')), 'upsert status done → completed');
select pg_temp.expect_error($$ select public.journey_task_upsert('{"title": ""}'::jsonb, 'member') $$, 'em falta');
select pg_temp.expect_error($$ select public.journey_task_upsert(jsonb_build_object('title', repeat('x', 201)), 'member') $$, 'entre 1 e 200');
select pg_temp.expect_error($$ select public.journey_task_upsert('{"title": "x", "due_date": "not-a-date"}'::jsonb, 'member') $$, 'Data limite');
select pg_temp.expect_error($$ select public.journey_task_upsert('{"title": "x"}'::jsonb, 'staff') $$, 'Ator inválido');
select set_config('test.M1', (public.journey_milestone_upsert('{"title": "Visto aprovado", "stage": "receive_visa", "target_date": "2027-03-01"}'::jsonb, 'member') ->> 'id'), false);
select public.journey_milestone_upsert(jsonb_build_object('id', pg_temp.id('M1'), 'reached', true), 'member');
select pg_temp.check((select reached_at is not null from public.journey_milestones where id = pg_temp.id('M1')), 'milestone reached');
select set_config('test.B1', (public.journey_budget_item_upsert('{"label": "Taxa do visto", "category": "visa_fees", "planned_amount": 90.5, "currency": "eur"}'::jsonb, 'panfilo') ->> 'id'), false);
select pg_temp.check((select planned_amount = 90.50 and currency = 'EUR' and source = 'panfilo' from public.journey_budget_items where id = pg_temp.id('B1')), 'budget item normalized');
select pg_temp.expect_error($$ select public.journey_budget_item_upsert('{"label": "x", "planned_amount": "90"}'::jsonb, 'member') $$, 'Montante inválido');
insert into public.journey_expenses (user_id, description, amount, currency) values (pg_temp.id('A'), 'Fotografias', 12, 'EUR');
reset role;

-- B can neither see nor touch A's rows, through the policies or the functions.
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check((select count(*) = 0 from public.journey_tasks), 'B sees none of A''s tasks');
select pg_temp.check((select count(*) = 0 from public.journey_milestones), 'B sees none of A''s milestones');
select pg_temp.check((select count(*) = 0 from public.journey_budget_items), 'B sees none of A''s budget');
select pg_temp.check((select count(*) = 0 from public.journey_audit_events), 'B sees none of A''s audit trail');
select pg_temp.expect_error(format($$ select public.journey_task_upsert(jsonb_build_object('id', %L, 'title', 'hijack'), 'member') $$, pg_temp.id('T1')), 'não encontrada');
select pg_temp.expect_error(format($$ select public.journey_milestone_upsert(jsonb_build_object('id', %L, 'title', 'hijack'), 'member') $$, pg_temp.id('M1')), 'não encontrado');
select pg_temp.expect_error(format($$ insert into public.journey_task_dependencies (task_id, depends_on_task_id, user_id) values (%L, %L, %L) $$, pg_temp.id('T1'), pg_temp.id('T1'), pg_temp.id('B')), 'check|violates');
-- The audit trail is append-only: no direct insert, update or delete, even on one's own rows.
select pg_temp.expect_error($$ insert into public.journey_audit_events (user_id, actor, action, entity) values (pg_temp.id('B'), 'member', 'x.y', 'thing') $$, 'permission denied');
select pg_temp.expect_error($$ select public.journey_audit_write('staff', 'x.y', 'thing') $$, 'Ator inválido');
reset role;
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error($$ update public.journey_audit_events set action = 'task.deleted' $$, 'permission denied');
select pg_temp.expect_error($$ delete from public.journey_audit_events $$, 'permission denied');
reset role;

-- Dependencies: both tasks must be the member's own.
select pg_temp.act('A'); set local role authenticated;
select set_config('test.T2', (public.journey_task_upsert('{"title": "Reunir certidões"}'::jsonb, 'member') ->> 'id'), false);
insert into public.journey_task_dependencies (task_id, depends_on_task_id, user_id) values (pg_temp.id('T1'), pg_temp.id('T2'), pg_temp.id('A'));
select pg_temp.check((select count(*) = 1 from public.journey_task_dependencies), 'dependency between own tasks');
reset role;
select pg_temp.act('B'); set local role authenticated;
select set_config('test.TB', (public.journey_task_upsert('{"title": "B task"}'::jsonb, 'member') ->> 'id'), false);
select pg_temp.expect_error(format($$ insert into public.journey_task_dependencies (task_id, depends_on_task_id, user_id) values (%L, %L, %L) $$, pg_temp.id('TB'), pg_temp.id('T1'), pg_temp.id('B')), 'row-level security');
reset role;

-- ───────────────────────────── 3. Official sources ──────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((select count(*) >= 40 from public.official_sources where is_active), 'the seeded registry is readable');
select pg_temp.check((select count(*) >= 3 from public.official_sources where country_code = 'PT'), 'Portugal has its sources');
select pg_temp.expect_error($$ insert into public.official_sources (country_code, topic, authority, title, source_url) values ('PT', 'visa', 'Me', 'Mine', 'https://evil.example') $$, 'permission denied');
select pg_temp.expect_error($$ update public.official_sources set source_url = 'https://evil.example' $$, 'permission denied');
select pg_temp.expect_error($$ select public.official_sources_admin_upsert('{"country_code": "PT", "topic": "visa", "authority": "X", "title": "Y", "source_url": "https://x.example"}'::jsonb) $$, 'Não autorizado');
reset role;
select pg_temp.act('S'); set local role authenticated;
select set_config('test.SRC', (public.official_sources_admin_upsert('{"country_code": "pt", "topic": "study", "authority": "DGES", "title": "Estudar em Portugal", "source_url": "https://www.dges.gov.pt/pt/estudar", "verified": true}'::jsonb) ->> 'id'), false);
select pg_temp.check((select country_code = 'PT' and verified_at is not null and verified_by = pg_temp.id('S') from public.official_sources where id = pg_temp.id('SRC')), 'staff adds a verified source');
select public.official_sources_admin_upsert(jsonb_build_object('id', pg_temp.id('SRC'), 'source_url', 'https://www.dges.gov.pt/pt/outra'));
select pg_temp.check((select verified_at is null from public.official_sources where id = pg_temp.id('SRC')), 'a changed address loses its verification');
select pg_temp.expect_error($$ select public.official_sources_admin_upsert('{"country_code": "PT", "topic": "visa", "authority": "Someone", "title": "Insecure", "source_url": "http://insecure.example/page"}'::jsonb) $$, 'official_sources_source_url_check');
-- An address with credentials is refused by the platform's link validator or by the CHECK, whichever runs first.
select pg_temp.expect_error($$ select public.official_sources_admin_upsert('{"country_code": "PT", "topic": "visa", "authority": "Someone", "title": "Odd", "source_url": "https://user:pw@evil.example/"}'::jsonb) $$, 'source_url_check|disallowed or ambiguous');
reset role;

-- ───────────────────────────── 4. The signed assessment and its provenance ─────────────────────
do $$
declare
  a uuid := pg_temp.id('A');
  src_pt uuid := (select id from public.official_sources where country_code = 'PT' and topic = 'visa' limit 1);
  src_aima uuid := (select id from public.official_sources where country_code = 'PT' and topic = 'immigration_authority' limit 1);
  ms bigint := pg_temp.now_ms();
  body text;
  sig text;
  res jsonb;
  pw record;
begin
  body := jsonb_build_object(
    'origin_country', 'Angola', 'destination_country', 'Portugal', 'destination_code', 'PT', 'purpose', 'work',
    'summary', 'Duas vias plausíveis para trabalhar em Portugal.', 'profile_snapshot', jsonb_build_object('goal_type', 'Trabalho'),
    'next_actions', jsonb_build_array(jsonb_build_object('title', 'Pedir o registo criminal', 'stage', 'gather_documents', 'priority', 'high')),
    'disclaimer', 'Informação geral, não é aconselhamento jurídico.',
    'model_id', '@cf/zai-org/glm-5.3-flash', 'prompt_version', 'assessment@1', 'input_tokens', 1200, 'output_tokens', 800,
    'pathways', jsonb_build_array(
      jsonb_build_object('name', 'Visto de procura de trabalho', 'eligibility', 'possible', 'summary', 'Permite procurar trabalho durante 120 dias.',
        'requirements', jsonb_build_array('Passaporte válido', 'Meios de subsistência'), 'steps', jsonb_build_array('Pedir no consulado'),
        'risks', jsonb_build_array('Prazo curto'),
        'estimated_cost', jsonb_build_object('amount_min', 90, 'amount_max', 90, 'currency', 'EUR', 'source_id', src_pt),
        'estimated_timeline', jsonb_build_object('min_weeks', 4, 'max_weeks', 12, 'source_id', gen_random_uuid()),
        'source_ids', jsonb_build_array(src_pt, src_aima, 'not-a-uuid', gen_random_uuid())),
      jsonb_build_object('name', 'Visto de trabalho subordinado', 'eligibility', 'likely', 'summary', 'Com contrato de trabalho.',
        'estimated_cost', jsonb_build_object('amount_min', 90, 'currency', 'EUR'),
        'source_ids', jsonb_build_array(src_pt))
    )
  )::text;
  sig := pg_temp.sign(a, ms, body);

  perform pg_temp.act('A'); set local role authenticated;
  -- Tampered content, wrong signature, expired: refused before anything is written.
  perform pg_temp.expect_error(format($q$ select public.immigration_assessment_record(%s, %L, %L) $q$, ms, replace(body, 'Angola', 'Brasil'), sig), 'Assinatura inválida');
  perform pg_temp.expect_error(format($q$ select public.immigration_assessment_record(%s, %L, %L) $q$, ms - 400000, body, pg_temp.sign(a, ms - 400000, body)), 'expirada');
  perform pg_temp.expect_error(format($q$ select public.immigration_assessment_record(%s, %L, %L) $q$, ms, body, repeat('0', 64)), 'Assinatura inválida');
  perform pg_temp.check((select count(*) = 0 from public.immigration_assessments), 'nothing recorded by refused calls');

  res := public.immigration_assessment_record(ms, body, sig);
  perform pg_temp.check((res ->> 'success')::boolean and (res ->> 'pathways')::int = 2 and (res ->> 'sources')::int = 2, 'recorded with two pathways and two real sources: ' || res::text);
  perform set_config('test.AS1', res ->> 'id', false);

  select * into pw from public.immigration_assessment_pathways where assessment_id = (res ->> 'id')::uuid and rank = 1;
  perform pg_temp.check(pw.estimated_cost is not null and (pw.estimated_cost ->> 'source_id')::uuid = src_pt, 'a cost citing a real source is kept');
  perform pg_temp.check(pw.estimated_timeline is null, 'a timeline citing an unknown source is dropped');
  perform pg_temp.check(array_length(pw.source_ids, 1) = 2 and src_pt = any (pw.source_ids) and src_aima = any (pw.source_ids), 'only real, active sources are provenance');
  select * into pw from public.immigration_assessment_pathways where assessment_id = (res ->> 'id')::uuid and rank = 2;
  perform pg_temp.check(pw.estimated_cost is null, 'a cost without a source is dropped');
  perform pg_temp.check((select array_length(source_ids, 1) = 2 from public.immigration_assessments where id = (res ->> 'id')::uuid), 'the assessment lists its distinct sources');
  perform pg_temp.check((select count(*) = 1 from public.journey_audit_events where entity_id = (res ->> 'id')::uuid and action = 'assessment.recorded'), 'the assessment is audited');
  -- The same signature a second time is a new row only within the window; the Worker never resends it, and
  -- the read returns the owner's latest with its sources.
  perform pg_temp.check((public.immigration_assessment_get() ->> 'id') = (res ->> 'id'), 'get() answers the latest');
  perform pg_temp.check(jsonb_array_length(public.immigration_assessment_get() -> 'sources') = 2, 'get() carries the cited sources');
  perform pg_temp.check(jsonb_array_length(public.immigration_assessment_get() -> 'pathways') = 2, 'get() carries the pathways');
  -- Direct writes are impossible for the owner too.
  perform pg_temp.expect_error($q$ insert into public.immigration_assessments (user_id, destination_country, summary, disclaimer, model_id, prompt_version, issued_at) values (pg_temp.id('A'), 'X', 'y', 'z', 'model', 'v', now()) $q$, 'permission denied');
  perform pg_temp.expect_error($q$ update public.immigration_assessments set summary = 'forged' $q$, 'permission denied');
  reset role;
end $$;

select pg_temp.act('B'); set local role authenticated;
select pg_temp.check((select count(*) = 0 from public.immigration_assessments), 'B sees none of A''s assessments');
select pg_temp.check((select count(*) = 0 from public.immigration_assessment_pathways), 'B sees none of A''s pathways');
select pg_temp.check(public.immigration_assessment_get(pg_temp.id('AS1')) is null, 'B cannot read A''s assessment by id');
reset role;

-- ───────────────────────────── 5. Entitlements from real rows ───────────────────────────────────
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check((public.immitrip_entitlements() ->> 'tier') = 'free' and (public.immitrip_entitlements() #>> '{features,assessments_per_month}')::int = 1, 'no plan, no organization → free, 1 assessment a month');
reset role;
insert into public.ai_subscriptions (user_id, plan_id, current_period_end) select pg_temp.id('B'), id, now() + interval '30 days' from public.ai_plans where code = 'visa';
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check((public.immitrip_entitlements() ->> 'tier') = 'premium' and (public.immitrip_entitlements() ->> 'plan_code') = 'visa', 'an active Visa plan → premium');
reset role;
update public.ai_subscriptions set current_period_end = now() - interval '1 day' where user_id = pg_temp.id('B');
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check((public.immitrip_entitlements() ->> 'tier') = 'free', 'an expired period → free again');
reset role;
insert into public.organizations (id, name, created_by) values (gen_random_uuid(), 'B Lda', pg_temp.id('B'));
insert into public.organization_members (organization_id, user_id, role) select id, pg_temp.id('B'), 'OWNER' from public.organizations where name = 'B Lda';
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check((public.immitrip_entitlements() ->> 'tier') = 'business' and (public.immitrip_entitlements() ->> 'business_member')::boolean, 'a member of an active organization → business');
reset role;
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.immitrip_entitlements() #>> '{usage,assessments_this_month}')::int = 1, 'the month''s assessments are counted');
reset role;

-- ───────────────────────────── 5b. The plan itself ──────────────────────────────────────────────
select pg_temp.act('B'); set local role authenticated;
do $$
declare r jsonb := public.journey_plan_upsert('{"destination_country": "Canadá", "origin_country": "Moçambique", "goal_type": "Estudo", "current_stage": "planning"}'::jsonb, 'panfilo');
begin
  perform pg_temp.check(r ->> 'destination_country' = 'Canadá' and r ->> 'current_stage' = 'planning', 'plan created: ' || r::text);
  -- B already had one task, so no starter tasks were added.
  perform pg_temp.check((r ->> 'starter_tasks')::int = 0, 'starter tasks only for an empty action plan');
  perform pg_temp.check((select planning_stage = 'has_plans' from public.journey_profiles where id = pg_temp.id('B')), 'the wizard path is recorded');
  r := public.journey_plan_upsert('{"visa_type": "Study permit"}'::jsonb, 'member');
  perform pg_temp.check(r ->> 'destination_country' = 'Canadá' and r ->> 'visa_type' = 'Study permit', 'an update keeps what it does not mention');
  perform pg_temp.expect_error($q$ select public.journey_plan_upsert('{"current_stage": "flying"}'::jsonb, 'member') $q$, 'Etapa inválida');
  perform pg_temp.check((select count(*) = 2 from public.journey_audit_events where entity = 'journey_profile' and user_id = pg_temp.id('B')), 'plan writes audited');
end $$;
reset role;
-- A fresh member with no tasks gets the four starter tasks.
do $$
declare v uuid := gen_random_uuid();
begin
  perform set_config('test.C', v::text, false);
  insert into auth.users (id, email) values (v, 'c-' || left(v::text, 8) || '@relocation-test.invalid');
  insert into public.profiles (id, full_name) values (v, 'User C');
end $$;
select pg_temp.act('C'); set local role authenticated;
select pg_temp.check((public.journey_plan_upsert('{"destination_country": "França"}'::jsonb, 'member') ->> 'starter_tasks')::int = 4, 'four starter tasks for an empty plan');
select pg_temp.check((select count(*) = 4 and bool_and(source = 'system' and status = 'todo') from public.journey_tasks where user_id = pg_temp.id('C')), 'starter tasks are system tasks, all open');
select pg_temp.check((select title like '%França' from public.journey_tasks where user_id = pg_temp.id('C') and sort_order = 4), 'the research task names the destination');
reset role;

-- ───────────────────────────── 6. The dashboard read ────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
insert into public.journey_profiles (id, destination_country, origin_country, current_stage, goal_type) values (pg_temp.id('A'), 'Portugal', 'Angola', 'gather_documents', 'Trabalho');
insert into public.journey_documents (user_id, title, level, status) values (pg_temp.id('A'), 'Passaporte', 1, 'pending');
do $$
declare d jsonb := public.relocation_dashboard_v1();
begin
  perform pg_temp.check(d #>> '{profile,destination_country}' = 'Portugal' and d #>> '{profile,current_stage}' = 'gather_documents', 'profile in the dashboard');
  -- A: T1 done, 'Pedir o passaporte' done, 'Traduzir diplomas' done, T2 open → 3 of 4.
  perform pg_temp.check((d #>> '{tasks,total}')::int = 4 and (d #>> '{tasks,done}')::int = 3 and (d #>> '{tasks,progress_percent}')::int = 75, 'progress from real task states: ' || (d -> 'tasks')::text);
  perform pg_temp.check(jsonb_array_length(d #> '{tasks,next}') = 1 and d #>> '{tasks,next,0,title}' = 'Reunir certidões', 'the open task is next');
  perform pg_temp.check((d #>> '{documents,total}')::int = 1 and (d #>> '{documents,pending}')::int = 1, 'documents counted');
  perform pg_temp.check(d #>> '{budget,planned,0,currency}' = 'EUR' and (d #>> '{budget,planned,0,total}')::numeric = 90.5 and (d #>> '{budget,spent,0,total}')::numeric = 12, 'planned and spent by currency');
  perform pg_temp.check((d #>> '{milestones,reached}')::int = 1 and (d #>> '{milestones,total}')::int = 1, 'milestones counted');
  perform pg_temp.check(d #>> '{assessment,destination_country}' = 'Portugal' and (d #>> '{assessment,pathways}')::int = 2, 'latest assessment summarized');
  perform pg_temp.check(jsonb_array_length(d -> 'activity') >= 4, 'recent activity listed');
end $$;
reset role;
select pg_temp.act('B'); set local role authenticated;
do $$
declare d jsonb := public.relocation_dashboard_v1();
begin
  perform pg_temp.check(d #>> '{profile,destination_country}' = 'Canadá' and d #>> '{profile,current_stage}' = 'planning', 'B''s own plan, written through journey_plan_upsert');
  perform pg_temp.check((d #>> '{tasks,total}')::int = 1 and (d #>> '{tasks,progress_percent}')::int = 0, 'B''s own task only');
  perform pg_temp.check(d -> 'assessment' is null or jsonb_typeof(d -> 'assessment') = 'null', 'B has no assessment');
end $$;
reset role;

-- ───────────────────────────── 7. Privileges: anon reaches nothing ──────────────────────────────
set local role anon;
select pg_temp.expect_error($$ select public.relocation_dashboard_v1() $$, 'permission denied');
select pg_temp.expect_error($$ select public.immitrip_entitlements() $$, 'permission denied');
select pg_temp.expect_error($$ select public.journey_task_upsert('{"title": "x"}'::jsonb) $$, 'permission denied');
select pg_temp.expect_error($$ select * from public.official_sources $$, 'permission denied');
select pg_temp.expect_error($$ select * from public.immigration_assessments $$, 'permission denied');
select pg_temp.expect_error($$ select * from public.immitrip_tier_features $$, 'permission denied');
reset role;
-- Signed in but without a session claim, every function refuses too (fail closed).
set local role authenticated;
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.expect_error($$ select public.relocation_dashboard_v1() $$, 'Não autorizado');
select pg_temp.expect_error($$ select public.immitrip_entitlements() $$, 'Não autorizado');
select pg_temp.expect_error($$ select public.journey_task_upsert('{"title": "x"}'::jsonb) $$, 'Não autorizado');
select pg_temp.expect_error($$ select public.immigration_assessment_record(1, 'x', repeat('0', 64)) $$, 'Não autorizado');
reset role;

select 'ALL RELOCATION FOUNDATION TESTS PASSED';
rollback;
