-- Relocation (HIMMIH Business product) — relocation cases: the switch, the roles, tenant isolation, validation,
-- the checklist, the timeline and the consent loop with the person being relocated.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_business_db_tests.sh).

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
/** A case as the organization sends it: a hire moving from Brazil to Lisbon in two months, with a budget. */
create function pg_temp.case_json(p_name text, p_extra jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select jsonb_build_object(
    'employee_name', p_name, 'role_title', 'Backend engineer', 'origin_country', 'BR', 'destination_country', 'PT',
    'destination_city', 'Lisboa', 'target_date', (current_date + 60)::text, 'budget_amount', 4500, 'budget_currency', 'EUR',
    'notes', 'Visa D3 pathway; the lawyer has the file.'
  ) || p_extra;
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- A: owner of OA.  H: its HIRING_MANAGER.  N: its ANALYST.  M: a plain member.  X: owner of OX.
-- E: the person being relocated (a HIMMIH member, in no organization).  F: another member, in none.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'H', 'N', 'M', 'X', 'E', 'F'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@relocation-test.invalid');
    insert into public.profiles (id, full_name, profession, username) values (v, 'User ' || n, 'Engineer', 'user_' || lower(n) || left(v::text, 6));
  end loop;
  update public.business_settings set value = 'true' where key = 'business.enabled';
end $$;
select set_config('test.E_username', (select username from public.profiles where id = pg_temp.id('E')), false);

select pg_temp.act('A'); set local role authenticated;
select set_config('test.OA', (public.business_create_organization('A Tech', 'A Tech Lda', 'COMPANY', 'PT', '123456789') ->> 'id'), false);
reset role;
select pg_temp.act('X'); set local role authenticated;
select set_config('test.OX', (public.business_create_organization('X Co', 'X Co Lda', 'COMPANY', 'PT', '501964843') ->> 'id'), false);
reset role;
insert into public.organization_members (organization_id, user_id, role) values
  (pg_temp.id('OA'), pg_temp.id('H'), 'HIRING_MANAGER'), (pg_temp.id('OA'), pg_temp.id('N'), 'ANALYST'), (pg_temp.id('OA'), pg_temp.id('M'), 'MEMBER');

-- E's own journey on immitrip.com: a stage and three action-plan tasks, one done, one overdue.
insert into public.journey_profiles (id, current_stage, destination_country) values (pg_temp.id('E'), 'apply_visa', 'Portugal');
insert into public.journey_tasks (user_id, title, status, is_completed, due_date) values
  (pg_temp.id('E'), 'Passport renewed', 'done', true, current_date - 10),
  (pg_temp.id('E'), 'Book the consulate', 'todo', false, current_date - 1),
  (pg_temp.id('E'), 'Translate diploma', 'in_progress', false, current_date + 20);

-- ── 1. The switch, the roles and the permissions ───────────────────────────────────────
select pg_temp.check((select value = 'false'::jsonb from public.business_settings where key = 'business.relocation.enabled'), 'relocation starts OFF, like every product switch');
select pg_temp.check(public.business_role_allows('HIRING_MANAGER', 'relocation.manage') and public.business_role_allows('HIRING_MANAGER', 'relocation.read'), 'hiring manager runs relocation');
select pg_temp.check(public.business_role_allows('RECRUITER', 'relocation.manage'), 'recruiter runs relocation');
select pg_temp.check(public.business_role_allows('ANALYST', 'relocation.read') and not public.business_role_allows('ANALYST', 'relocation.manage'), 'analyst reads only');
select pg_temp.check(public.business_role_allows('BILLING_MANAGER', 'relocation.read') and not public.business_role_allows('BILLING_MANAGER', 'relocation.manage'), 'billing reads only');
select pg_temp.check(not public.business_role_allows('MEMBER', 'relocation.read') and not public.business_role_allows('SALES_MANAGER', 'relocation.read'), 'member and sales manager get nothing');
select pg_temp.check(public.business_role_allows('SALES_MANAGER', 'market.manage') and public.business_role_allows('OWNER', 'taxid.manage') and not public.business_role_allows('ADMIN', 'taxid.manage'), 'the older permissions are untouched');

select pg_temp.act('H'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_relocation_summary(%L)$q$, pg_temp.id('OA')), 'Relocation is not open yet');
reset role;
update public.business_settings set value = 'true' where key = 'business.relocation.enabled';

-- ── 2. Roles inside the organization ───────────────────────────────────────────────────
select pg_temp.act('M'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_relocation_summary(%L)$q$, pg_temp.id('OA')), 'does not allow');
reset role;
select pg_temp.act('N'); set local role authenticated;
select pg_temp.check((public.business_relocation_summary(pg_temp.id('OA')) -> 'cases') = '{}'::jsonb, 'analyst reads the (empty) summary');
select pg_temp.expect_error(format($q$select public.business_relocation_save_case(%L, null, pg_temp.case_json('Maria Silva'))$q$, pg_temp.id('OA')), 'does not allow');
reset role;

-- ── 3. Opening a case, and what the organization gets back ─────────────────────────────
select pg_temp.act('H'); set local role authenticated;
select set_config('test.C1', (public.business_relocation_save_case(pg_temp.id('OA'), null, pg_temp.case_json('Maria Silva')) ->> 'id'), false);
select pg_temp.check((select c.stage = 'intake' and c.status = 'open' and c.link_status = 'none' and c.employee_user_id is null and c.created_by = pg_temp.id('H')
                        from public.organization_relocation_cases c where c.id = pg_temp.id('C1')), 'a new case starts at intake, open, unlinked, by its creator');
select pg_temp.check((public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) ->> 'notes') = 'Visa D3 pathway; the lawyer has the file.', 'the notes come back when one case is opened');
select pg_temp.check(not (public.business_relocation_list_cases(pg_temp.id('OA')) -> 0) ? 'notes', 'the list never carries the notes');
select pg_temp.check(jsonb_array_length(public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'events') = 1
                     and (public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'events' -> 0 ->> 'kind') = 'created', 'the timeline opens with "created"');
select pg_temp.check((public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'employee_progress') = 'null'::jsonb, 'no progress while nobody is linked');

-- Validation: the database refuses what the form must never send.
select pg_temp.expect_error(format($q$select public.business_relocation_save_case(%L, null, pg_temp.case_json('M'))$q$, pg_temp.id('OA')), 'name must be 2 to 120');
select pg_temp.expect_error(format($q$select public.business_relocation_save_case(%L, null, pg_temp.case_json('Maria Silva', '{"destination_country": ""}'))$q$, pg_temp.id('OA')), 'choose the destination country');
select pg_temp.expect_error(format($q$select public.business_relocation_save_case(%L, null, pg_temp.case_json('Maria Silva', '{"budget_currency": null}'))$q$, pg_temp.id('OA')), 'check the budget currency');
select pg_temp.expect_error(format($q$select public.business_relocation_save_case(%L, null, pg_temp.case_json('maria@example.com'))$q$, pg_temp.id('OA')), 'cannot contain links or e-mail');
select pg_temp.expect_error(format($q$select public.business_relocation_save_case(%L, null, pg_temp.case_json('Maria Silva', '{"target_date": "not-a-date"}'))$q$, pg_temp.id('OA')), 'not valid');
select pg_temp.expect_error(format($q$select public.business_relocation_save_case(%L, null, pg_temp.case_json('Maria Silva', '{"origin_country": "Brasil"}'))$q$, pg_temp.id('OA')), 'choose a country');
-- A budget without a number drops its currency; a case without a budget is fine.
select pg_temp.check((public.business_relocation_save_case(pg_temp.id('OA'), null, pg_temp.case_json('João Pereira', '{"budget_amount": null, "budget_currency": "USD"}')) ->> 'budget_currency') is null, 'no budget, no currency');
reset role;

-- ── 4. Tenant isolation ────────────────────────────────────────────────────────────────
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_relocation_get_case(%L, %L)$q$, pg_temp.id('OX'), pg_temp.id('C1')), 'not found');
select pg_temp.expect_error(format($q$select public.business_relocation_get_case(%L, %L)$q$, pg_temp.id('OA'), pg_temp.id('C1')), 'not found');
select pg_temp.expect_error(format($q$select public.business_relocation_set_stage(%L, %L, 'visa')$q$, pg_temp.id('OX'), pg_temp.id('C1')), 'not found');
select pg_temp.check((select count(*) from public.organization_relocation_cases) = 0, 'another organization sees no rows at all');
select pg_temp.check((select count(*) from public.organization_relocation_events) = 0, 'nor its timeline');
reset role;
select pg_temp.act('H'); set local role authenticated;
select pg_temp.check((select count(*) from public.organization_relocation_cases) = 2, 'a member reads the organization''s own cases');
select pg_temp.expect_error($q$insert into public.organization_relocation_cases (organization_id, employee_name, destination_country) values (pg_temp.id('OA'), 'Direct Write', 'PT')$q$, 'permission denied');
select pg_temp.expect_error(format($q$update public.organization_relocation_cases set stage = 'arrived' where id = %L$q$, pg_temp.id('C1')), 'permission denied');
reset role;
select pg_temp.act('E'); set local role authenticated;
select pg_temp.check((select count(*) from public.organization_relocation_cases) = 0, 'the person being relocated never reads the table (the notes are private)');
reset role;

-- ── 5. Stage, status and the checklist ─────────────────────────────────────────────────
select pg_temp.act('H'); set local role authenticated;
select pg_temp.check((public.business_relocation_set_stage(pg_temp.id('OA'), pg_temp.id('C1'), 'visa') ->> 'stage') = 'visa', 'stage moves to visa');
select pg_temp.expect_error(format($q$select public.business_relocation_set_stage(%L, %L, 'flying')$q$, pg_temp.id('OA'), pg_temp.id('C1')), 'choose a stage');
select pg_temp.check((select count(*) from public.organization_relocation_events e where e.case_id = pg_temp.id('C1') and e.kind = 'stage_changed' and e.from_value = 'intake' and e.to_value = 'visa') = 1, 'the stage change is on the timeline');

select set_config('test.T1', (public.business_relocation_save_task(pg_temp.id('OA'), pg_temp.id('C1'), null, jsonb_build_object('title', 'Book the flights', 'due_date', (current_date - 1)::text)) -> 'tasks' -> 0 ->> 'id'), false);
select pg_temp.expect_error(format($q$select public.business_relocation_save_task(%L, %L, null, jsonb_build_object('title', 'Hi'))$q$, pg_temp.id('OA'), pg_temp.id('C1')), 'task must be 3 to 160');
select pg_temp.expect_error(format($q$select public.business_relocation_save_task(%L, %L, null, jsonb_build_object('title', 'Find a flat', 'assignee_user_id', %L))$q$, pg_temp.id('OA'), pg_temp.id('C1'), pg_temp.id('X')), 'member of the organization');
select set_config('test.T2', (public.business_relocation_save_task(pg_temp.id('OA'), pg_temp.id('C1'), null, jsonb_build_object('title', 'Find a flat', 'assignee_user_id', pg_temp.id('N')::text)) -> 'tasks' -> 1 ->> 'id'), false);
select pg_temp.check((select count(*) from public.organization_relocation_tasks t where t.case_id = pg_temp.id('C1')) = 2, 'two tasks on the case');
select pg_temp.check((public.business_relocation_summary(pg_temp.id('OA')) ->> 'overdue_tasks')::int = 1 and (public.business_relocation_summary(pg_temp.id('OA')) ->> 'open_tasks')::int = 2, 'the summary counts open and overdue tasks');
select public.business_relocation_set_task_status(pg_temp.id('OA'), pg_temp.id('T1'), 'done');
select pg_temp.check((select t.completed_at is not null from public.organization_relocation_tasks t where t.id = pg_temp.id('T1')), 'a done task records when');
select pg_temp.check((public.business_relocation_summary(pg_temp.id('OA')) ->> 'overdue_tasks')::int = 0, 'a done task is no longer overdue');
select pg_temp.expect_error(format($q$select public.business_relocation_set_task_status(%L, %L, 'later')$q$, pg_temp.id('OA'), pg_temp.id('T2')), 'choose a status');

select public.business_relocation_add_note(pg_temp.id('OA'), pg_temp.id('C1'), 'Lawyer confirmed the appointment.');
select pg_temp.expect_error(format($q$select public.business_relocation_add_note(%L, %L, '   ')$q$, pg_temp.id('OA'), pg_temp.id('C1')), 'note must be 1 to 2000');
select pg_temp.check((select count(*) from public.organization_relocation_events e where e.case_id = pg_temp.id('C1') and e.kind = 'note' and e.note = 'Lawyer confirmed the appointment.') = 1, 'the note is on the timeline');

select pg_temp.check((public.business_relocation_summary(pg_temp.id('OA')) -> 'budget' ->> 'currency') = 'EUR'
                     and (public.business_relocation_summary(pg_temp.id('OA')) -> 'budget' ->> 'total')::numeric = 4500
                     and (public.business_relocation_summary(pg_temp.id('OA')) -> 'cases' ->> 'open')::int = 2
                     and jsonb_array_length(public.business_relocation_summary(pg_temp.id('OA')) -> 'upcoming') = 2, 'the summary adds the budget in the main currency and lists what is coming');

-- Closing freezes the case; reopening thaws it.
select pg_temp.check((public.business_relocation_set_status(pg_temp.id('OA'), pg_temp.id('C1'), 'closed') ->> 'closed_at') is not null, 'closing records when');
select pg_temp.expect_error(format($q$select public.business_relocation_save_case(%L, %L, pg_temp.case_json('Maria Silva'))$q$, pg_temp.id('OA'), pg_temp.id('C1')), 'case is closed');
select pg_temp.expect_error(format($q$select public.business_relocation_set_task_status(%L, %L, 'done')$q$, pg_temp.id('OA'), pg_temp.id('T2')), 'case is closed');
select pg_temp.check((public.business_relocation_set_status(pg_temp.id('OA'), pg_temp.id('C1'), 'open') ->> 'closed_at') is null, 'reopened');
select pg_temp.check((public.business_relocation_save_case(pg_temp.id('OA'), pg_temp.id('C1'), pg_temp.case_json('Maria Silva', '{"destination_city": "Porto"}')) ->> 'destination_city') = 'Porto', 'an open case can be edited');
reset role;

-- ── 6. The consent loop with the person being relocated ────────────────────────────────
select pg_temp.act('H'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_relocation_invite_employee(%L, %L, 'nobody_here')$q$, pg_temp.id('OA'), pg_temp.id('C1')), 'no HIMMIH account');
select pg_temp.expect_error(format($q$select public.business_relocation_invite_employee(%L, %L, 'x')$q$, pg_temp.id('OA'), pg_temp.id('C1')), 'enter a HIMMIH username');
select pg_temp.check((public.business_relocation_invite_employee(pg_temp.id('OA'), pg_temp.id('C1'), current_setting('test.E_username')) ->> 'link_status') = 'invited', 'invited by username');
select pg_temp.check((public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'employee' ->> 'id') = pg_temp.id('E')::text, 'the invited account shows on the case');
select pg_temp.check((public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'employee_progress') = 'null'::jsonb, 'still no progress: nothing is shared before acceptance');
select pg_temp.check((public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'shared_dashboard') = 'null'::jsonb, 'shared dashboard stays null while invite is pending');
select pg_temp.expect_error(format($q$select public.business_relocation_invite_employee(%L, %L, %L)$q$, pg_temp.id('OA'), pg_temp.id('C1'), current_setting('test.E_username')), 'already linked');
reset role;
select pg_temp.check((select count(*) from public.notifications n where n.user_id = pg_temp.id('E') and n.type = 'relocation_case' and n.link_path = '/relocation') = 1, 'the person is told, on immitrip.com');

select pg_temp.act('F'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.relocation_case_invitations()) = 0, 'somebody else has no invitation');
select pg_temp.expect_error(format($q$select public.relocation_case_respond(%L, true)$q$, pg_temp.id('C1')), 'not found');
reset role;
select pg_temp.act('E'); set local role authenticated;
select pg_temp.check((public.relocation_case_invitations() -> 0 -> 'organization' ->> 'name') = 'A Tech'
                     and (public.relocation_case_invitations() -> 0 ->> 'status') = 'invited', 'the person sees who invited them');
select pg_temp.check((public.relocation_case_respond(pg_temp.id('C1'), true) ->> 'status') = 'linked', 'accepted');
select pg_temp.expect_error(format($q$select public.relocation_case_respond(%L, true)$q$, pg_temp.id('C1')), 'no longer open');
reset role;
select pg_temp.act('H'); set local role authenticated;
select pg_temp.check((public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'employee_progress' ->> 'stage') = 'apply_visa'
                     and (public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'employee_progress' ->> 'tasks_total')::int = 3
                     and (public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'employee_progress' ->> 'tasks_done')::int = 1
                     and (public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'employee_progress' ->> 'tasks_overdue')::int = 1
                     and (public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'employee_progress' ->> 'progress_percent')::int = 33, 'once linked, the organization sees the stage and the counts');
select pg_temp.check((public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'shared_dashboard' -> 'tasks' ->> 'total')::int = 3
                     and (public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'shared_dashboard' -> 'tasks' -> 'items' -> 0 ->> 'title') is not null, 'once linked, shared dashboard mirrors Relocação tasks');
select pg_temp.check((public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'shared_dashboard') ? 'logistics'
                     and (public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'shared_dashboard') ? 'documents'
                     and (public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'shared_dashboard' -> 'profile') ? 'current_stage', 'once linked, shared dashboard carries the full Painel de Viagem blocks');
select pg_temp.check((public.business_relocation_summary(pg_temp.id('OA')) ->> 'linked')::int = 1, 'the summary counts the link');
reset role;
select pg_temp.check((select count(*) from public.notifications n where n.user_id = pg_temp.id('H') and n.type = 'relocation_case') = 1, 'the case''s creator is told of the answer');

-- The person ends the sharing: the link goes, nothing of theirs stays.
select pg_temp.act('E'); set local role authenticated;
select pg_temp.check((public.relocation_case_respond(pg_temp.id('C1'), false) ->> 'status') = 'declined', 'the person withdraws');
select pg_temp.check(jsonb_array_length(public.relocation_case_invitations()) = 0, 'and no longer sees the case');
reset role;
select pg_temp.act('H'); set local role authenticated;
select pg_temp.check((public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) ->> 'link_status') = 'declined'
                     and (public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'employee') = 'null'::jsonb
                     and (public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C1')) -> 'employee_progress') = 'null'::jsonb, 'the organization sees the link ended and no account');
-- The organization can invite again by the @-search user id (no typed username), then end the link.
select pg_temp.check((public.business_relocation_invite_employee(pg_temp.id('OA'), pg_temp.id('C1'), null, pg_temp.id('E')) ->> 'link_status') = 'invited', 'invited again by user id after a decline');
select pg_temp.check((public.business_relocation_unlink_employee(pg_temp.id('OA'), pg_temp.id('C1')) ->> 'link_status') = 'revoked', 'the organization withdraws its invitation');
select pg_temp.check((select c.employee_user_id is null from public.organization_relocation_cases c where c.id = pg_temp.id('C1')), 'the account reference is gone');
reset role;
select pg_temp.check((select count(*) from public.notifications n where n.user_id = pg_temp.id('E') and n.type = 'relocation_case') = 3, 'the person was told each time');

-- ── 7. Open from person: case + invite in one step (no form / destination may be null) ──
select pg_temp.act('H'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_relocation_open_from_person(%L, %L)$q$, pg_temp.id('OA'), pg_temp.id('H')), 'you cannot invite yourself');
select set_config('test.C_OPEN', (public.business_relocation_open_from_person(pg_temp.id('OA'), pg_temp.id('F')) ->> 'id'), false);
select pg_temp.check((public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C_OPEN')) ->> 'link_status') = 'invited', 'open_from_person invites');
select pg_temp.check((public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C_OPEN')) -> 'employee' ->> 'id') = pg_temp.id('F')::text, 'open_from_person attaches the person');
select pg_temp.check(char_length(public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C_OPEN')) ->> 'employee_name') >= 2, 'open_from_person seeds a name');
select pg_temp.check((select c.destination_country is null and c.origin_country is null and c.role_title is null and c.target_date is null
                        from public.organization_relocation_cases c where c.id = pg_temp.id('C_OPEN')),
                     'open_from_person does not seed journey fields while invite is pending');
select pg_temp.check((public.business_relocation_get_case(pg_temp.id('OA'), pg_temp.id('C_OPEN')) -> 'shared_dashboard') = 'null'::jsonb, 'open_from_person keeps dashboard private until access is granted');
select pg_temp.expect_error(format($q$select public.business_relocation_open_from_person(%L, %L)$q$, pg_temp.id('OA'), pg_temp.id('F')), 'already has an open case');
reset role;
select pg_temp.check((select count(*) from public.notifications n where n.user_id = pg_temp.id('F') and n.type = 'relocation_case' and n.link_path = '/relocation') = 1, 'open_from_person notifies the person');

-- ── 8. Records that cannot be rewritten ────────────────────────────────────────────────
select pg_temp.expect_error(format($q$update public.organization_relocation_events set note = 'rewritten' where case_id = %L$q$, pg_temp.id('C1')), 'append-only');
select pg_temp.expect_error(format($q$delete from public.organization_relocation_events where case_id = %L$q$, pg_temp.id('C1')), 'append-only');
select pg_temp.check((select count(*) from public.organization_audit_logs l where l.organization_id = pg_temp.id('OA') and l.action like 'relocation.%') >= 10, 'every change is in the organization''s audit log');

do $$ begin raise notice 'ALL RELOCATION TESTS PASSED'; end $$;
