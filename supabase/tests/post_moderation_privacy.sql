-- Post moderation privacy — the rules of 20261015190000_post_moderation_record.sql, as executable
-- checks. Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_platform_db_tests.sh),
-- after the migration, on the legacy rows posts_local_shim.sql committed before it. Impersonates
-- people the way PostgREST does (set local role authenticated + request.jwt.claims).
--
--   MOVED      The decisions written on posts before the migration are in post_moderation, and
--              no post row carries them any more.
--   CLOSED     The record's catalogue: RLS, one SELECT policy, (post_id, note) to authenticated
--              and nothing else to anyone, no publication; the writer and the guard pinned.
--   AUDIENCE   A note reaches its post's author and the admins — nobody else, whatever
--              fin_can_moderate() (the real definitions, extracted by the runner) says.
--   EMPTY      Whoever writes a post, admins included, the old columns stay null.
--   SHARED     The three shared projections carry no staff field and are the same for every caller.
--   WRITER     moderate_post records the decision and notifies once — for an admin only.
--
-- A  0d…a1  author of P1 (approved, note) and P2 (rejected business post, note)
-- M  0d…b1  member; author of P3 (approved, moderated without a note) and P4 (never moderated);
--           reposted P1
-- AD 0d…ad  admin. W 0d…d1 active 'approvals' worker. R 0d…d2 active 'reports' worker.
-- I  0d…d3  inactive 'approvals' worker. F 0d…d4 finance employee (user_roles.financial_role).

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.act(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;
-- The SQLSTATE a statement raises, or null when it succeeds (its effects then stay).
create function pg_temp.sqlstate_of(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

insert into auth.users (id) values
  ('0d000000-0000-4000-8000-0000000000d1'), ('0d000000-0000-4000-8000-0000000000d2'), ('0d000000-0000-4000-8000-0000000000d3'),
  ('0d000000-0000-4000-8000-0000000000d4');
insert into public.profiles (id, full_name) values
  ('0d000000-0000-4000-8000-0000000000d1', 'Wanda Aprovações'),
  ('0d000000-0000-4000-8000-0000000000d2', 'Rui Denúncias'),
  ('0d000000-0000-4000-8000-0000000000d3', 'Ivo Inactivo'),
  ('0d000000-0000-4000-8000-0000000000d4', 'Fátima Finanças');
insert into public.workers (id, permissions, is_active) values
  ('0d000000-0000-4000-8000-0000000000d1', '["approvals"]', true),
  ('0d000000-0000-4000-8000-0000000000d2', '["reports"]', true),
  ('0d000000-0000-4000-8000-0000000000d3', '["approvals"]', false);
insert into public.user_roles (user_id, financial_role) values ('0d000000-0000-4000-8000-0000000000d4', 'employee');

-- ── MOVED ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.check(
  (select note = 'nota-p1-privada' and moderated_by = '0d000000-0000-4000-8000-0000000000ad' and moderated_at = '2026-10-01 10:00:00+00'
     from public.post_moderation where post_id = '0d000000-0000-4000-8000-0000000000f1'),
  'P1''s note, moderator and time moved to its record');
select pg_temp.check(
  (select note = 'nota-p2-privada' and moderated_by = '0d000000-0000-4000-8000-0000000000ad' and moderated_at = '2026-10-02 10:00:00+00'
     from public.post_moderation where post_id = '0d000000-0000-4000-8000-0000000000f2'),
  'P2''s note, moderator and time moved to its record');
select pg_temp.check(
  (select note is null and moderated_by = '0d000000-0000-4000-8000-0000000000ad' and moderated_at = '2026-10-03 10:00:00+00'
     from public.post_moderation where post_id = '0d000000-0000-4000-8000-0000000000f3'),
  'P3, moderated without a note, has a record without one');
select pg_temp.check(not exists (select 1 from public.post_moderation where post_id = '0d000000-0000-4000-8000-0000000000f4'),
  'a post never moderated has no record');
select pg_temp.check(not exists (select 1 from public.posts
                                   where moderation_note is not null or moderated_by is not null or moderated_at is not null),
  'no post row carries a moderation value any more');

-- ── CLOSED ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.check((select relrowsecurity from pg_class where oid = 'public.post_moderation'::regclass),
  'row level security is on');
select pg_temp.check((select string_agg(polcmd::text, ',') from pg_policy where polrelid = 'public.post_moderation'::regclass) = 'r',
  'exactly one policy, and it is for SELECT');
select pg_temp.check(not exists (
    select 1 from pg_class c cross join lateral aclexplode(c.relacl) x
     where c.oid = 'public.post_moderation'::regclass
       and (x.grantee = 0 or x.grantee in (select oid from pg_roles where rolname in ('anon', 'authenticated', 'service_role')))),
  'no client role, and not service_role, holds a privilege on the table');
select pg_temp.check((
    select string_agg(a.attname || ':' || coalesce(r.rolname, 'PUBLIC') || ':' || x.privilege_type, ',' order by a.attname, x.privilege_type)
      from pg_attribute a cross join lateral aclexplode(a.attacl) x
      left join pg_roles r on r.oid = x.grantee
     where a.attrelid = 'public.post_moderation'::regclass and a.attnum > 0
  ) = 'note:authenticated:SELECT,post_id:authenticated:SELECT',
  'authenticated may read post_id and note, and nothing else; nobody else may touch a column');
select pg_temp.check(not exists (select 1 from pg_publication_tables where schemaname = 'public' and tablename = 'post_moderation'),
  'the record is in no publication (Realtime never carries it)');
select pg_temp.check((select count(*) from pg_proc p
                       where p.oid in ('public.moderate_post(uuid, text, text)'::regprocedure, 'public.enforce_post_moderation()'::regprocedure)
                         and p.prosecdef and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')) = 2,
  'the writer and the guard are SECURITY DEFINER with a fixed search_path');
select pg_temp.check(not has_function_privilege('public', 'public.enforce_post_moderation()', 'execute')
                     and not has_function_privilege('anon', 'public.enforce_post_moderation()', 'execute')
                     and not has_function_privilege('authenticated', 'public.enforce_post_moderation()', 'execute'),
  'the guard is not callable');
select pg_temp.check(has_function_privilege('authenticated', 'public.moderate_post(uuid, text, text)', 'execute')
                     and not has_function_privilege('anon', 'public.moderate_post(uuid, text, text)', 'execute'),
  'moderate_post: authenticated, never anon');
select pg_temp.check((select count(*) from pg_proc p
                       where p.oid in ('public.get_cached_feed_page(integer, timestamptz)'::regprocedure,
                                       'public.feed_hydrate_posts(uuid[])'::regprocedure,
                                       'public.get_cached_profile_view(uuid)'::regprocedure)
                         and not p.prosecdef
                         and has_function_privilege('authenticated', p.oid, 'execute')
                         and not has_function_privilege('anon', p.oid, 'execute')) = 3,
  'the three shared projections stay SECURITY INVOKER, callable by authenticated and not by anon');
select pg_temp.check(position('from public.post_moderation pm where pm.post_id = p.id' in pg_get_functiondef('public.search_project_entity(text, uuid)'::regprocedure)) > 0
                     and position('coalesce(p.moderated_at, p.created_at)' in pg_get_functiondef('public.search_project_entity(text, uuid)'::regprocedure)) = 0,
  'search reads a post''s moderation time from the record');

-- ── AUDIENCE ────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('0d000000-0000-4000-8000-0000000000a1');
set local role authenticated;
select pg_temp.check((select count(*) from public.post_moderation where note is not null) = 2, 'the author reads the notes of her two posts');
-- Column denial: only post_id and note exist for a client, and `*` names the others.
select pg_temp.check(pg_temp.sqlstate_of('select moderated_by from public.post_moderation') = '42501', 'the author cannot read moderated_by');
select pg_temp.check(pg_temp.sqlstate_of('select moderated_at from public.post_moderation') = '42501', 'the author cannot read moderated_at');
select pg_temp.check(pg_temp.sqlstate_of('select * from public.post_moderation') = '42501', 'the author cannot select *');
-- No client writes the record.
select pg_temp.check(pg_temp.sqlstate_of($q$insert into public.post_moderation (post_id, note) values ('0d000000-0000-4000-8000-0000000000f4', 'x')$q$) = '42501',
  'the author cannot insert a record');
select pg_temp.check(pg_temp.sqlstate_of($q$update public.post_moderation set note = 'x' where post_id = '0d000000-0000-4000-8000-0000000000f1'$q$) = '42501',
  'the author cannot rewrite her own record');
select pg_temp.check(pg_temp.sqlstate_of($q$delete from public.post_moderation where post_id = '0d000000-0000-4000-8000-0000000000f1'$q$) = '42501',
  'the author cannot delete her own record');
reset role;

select pg_temp.act('0d000000-0000-4000-8000-0000000000b1');
set local role authenticated;
select pg_temp.check((select count(*) from public.post_moderation where note is not null) = 0, 'a member reads no one else''s note');
select pg_temp.check((select count(*) from public.post_moderation) = 1, 'a member reads only the record of his own moderated post');
-- The note on the approved post he reposted, by every direct path a member has.
select pg_temp.check((select moderation_note is null and moderated_by is null and moderated_at is null
                        from public.posts where id = '0d000000-0000-4000-8000-0000000000f1'),
  'a member reads no moderation value off an approved post');
select pg_temp.check(position('nota-p1-privada' in (select to_jsonb(p)::text from public.posts p where p.id = '0d000000-0000-4000-8000-0000000000f1')) = 0,
  'select * of an approved post carries no note');
reset role;

select pg_temp.act('0d000000-0000-4000-8000-0000000000ad');
set local role authenticated;
select pg_temp.check((select count(*) from public.post_moderation where note is not null) = 2, 'the admin reads every note');
select pg_temp.check(pg_temp.sqlstate_of('select moderated_by from public.post_moderation') = '42501', 'the admin cannot read moderated_by either');
select pg_temp.check(pg_temp.sqlstate_of('select moderated_at from public.post_moderation') = '42501', 'the admin cannot read moderated_at either');
select pg_temp.check(pg_temp.sqlstate_of('select * from public.post_moderation') = '42501', 'the admin cannot select * either');
select pg_temp.check(pg_temp.sqlstate_of($q$update public.post_moderation set note = 'x' where post_id = '0d000000-0000-4000-8000-0000000000f1'$q$) = '42501',
  'the admin writes the record only through moderate_post');
reset role;

-- fin_can_moderate() admits an approvals worker and a finance employee (its real definition:
-- is_admin() or fin_my_rank() >= 1 or worker_has_permission('approvals')). Neither reads a note.
select pg_temp.check(position('fin_my_rank() >= 1' in pg_get_functiondef('public.fin_can_moderate()'::regprocedure)) > 0
                     and position('fin_role_rank(ur.financial_role)' in pg_get_functiondef('public.fin_my_rank()'::regprocedure)) > 0,
  '(the real fin_can_moderate and fin_my_rank are the ones under test)');
select pg_temp.act('0d000000-0000-4000-8000-0000000000d1');
set local role authenticated;
select pg_temp.check((select public.fin_can_moderate()), '(fin_can_moderate admits the approvals worker)');
select pg_temp.check((select count(*) from public.post_moderation) = 0, 'an approvals worker reads no record');
reset role;

select pg_temp.act('0d000000-0000-4000-8000-0000000000d4');
set local role authenticated;
select pg_temp.check((select public.fin_can_moderate()), '(fin_can_moderate admits the finance employee)');
select pg_temp.check((select count(*) from public.post_moderation) = 0, 'a finance employee reads no record');
reset role;

select pg_temp.act('0d000000-0000-4000-8000-0000000000d2');
set local role authenticated;
select pg_temp.check((select count(*) from public.post_moderation) = 0, 'a reports worker reads no record, although he reads every post');
select pg_temp.check((select count(*) from public.posts where id = '0d000000-0000-4000-8000-0000000000f2') = 1, '(the reports worker does read the rejected post)');
reset role;

select pg_temp.act('0d000000-0000-4000-8000-0000000000d3');
set local role authenticated;
select pg_temp.check((select count(*) from public.post_moderation) = 0, 'an inactive approvals worker reads no record');
reset role;

set local role anon;
select pg_temp.check(pg_temp.sqlstate_of('select note from public.post_moderation') = '42501', 'anon reads nothing');
reset role;

-- ── EMPTY ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('0d000000-0000-4000-8000-0000000000a1');
set local role authenticated;
insert into public.posts (id, author_id, content, moderation_note, moderated_by, moderated_at)
values ('0d000000-0000-4000-8000-0000000000f5', '0d000000-0000-4000-8000-0000000000a1', 'p5', 'forjada', '0d000000-0000-4000-8000-0000000000a1', now());
-- Her rejected post: she tries to approve it and to write the decision herself.
update public.posts
   set status = 'approved', moderation_note = 'forjada', moderated_by = '0d000000-0000-4000-8000-0000000000a1', moderated_at = now()
 where id = '0d000000-0000-4000-8000-0000000000f2';
reset role;
select pg_temp.check((select moderation_note is null and moderated_by is null and moderated_at is null
                        from public.posts where id = '0d000000-0000-4000-8000-0000000000f5'),
  'a new post is stored without moderation values, whatever its author sends');
select pg_temp.check((select status = 'rejected' and moderation_note is null and moderated_by is null and moderated_at is null
                        from public.posts where id = '0d000000-0000-4000-8000-0000000000f2'),
  'an author cannot approve her own post nor write a decision onto it');

select pg_temp.act('0d000000-0000-4000-8000-0000000000ad');
set local role authenticated;
insert into public.posts (id, author_id, content, status)
values ('0d000000-0000-4000-8000-0000000000f6', '0d000000-0000-4000-8000-0000000000ad', 'p6', 'approved');
update public.posts
   set moderation_note = 'nota-directa', moderated_by = '0d000000-0000-4000-8000-0000000000ad', moderated_at = now()
 where id = '0d000000-0000-4000-8000-0000000000f6';
reset role;
select pg_temp.check((select moderation_note is null and moderated_by is null and moderated_at is null
                        from public.posts where id = '0d000000-0000-4000-8000-0000000000f6'),
  'not even an admin writes the old columns directly');

-- ── SHARED ──────────────────────────────────────────────────────────────────────────────────
create temp table seen (fn text, caller text, v jsonb);
grant select, insert on seen to authenticated;
do $$
declare
  v_caller record;
begin
  for v_caller in select * from (values ('M', '0d000000-0000-4000-8000-0000000000b1'::uuid),
                                        ('A', '0d000000-0000-4000-8000-0000000000a1'::uuid),
                                        ('AD', '0d000000-0000-4000-8000-0000000000ad'::uuid)) as t(name, id) loop
    perform pg_temp.act(v_caller.id);
    set local role authenticated;
    insert into seen values
      ('feed_page', v_caller.name, public.get_cached_feed_page(0, null)),
      ('hydrate', v_caller.name, public.feed_hydrate_posts(array['0d000000-0000-4000-8000-0000000000f1', '0d000000-0000-4000-8000-0000000000f3',
                                                                 '0d000000-0000-4000-8000-0000000000f4']::uuid[])),
      ('profile_A', v_caller.name, public.get_cached_profile_view('0d000000-0000-4000-8000-0000000000a1')),
      ('profile_M', v_caller.name, public.get_cached_profile_view('0d000000-0000-4000-8000-0000000000b1'));
    reset role;
  end loop;
end $$;
select pg_temp.check((select count(*) from seen) = 12, 'four projections, three callers');
select pg_temp.check(not exists (select 1 from seen
                                  where jsonb_path_exists(v, '$.**.moderation_note')
                                     or jsonb_path_exists(v, '$.**.moderated_by')
                                     or jsonb_path_exists(v, '$.**.moderated_at')),
  'no shared projection carries a staff field, at any depth, for any caller');
select pg_temp.check(not exists (select 1 from seen where position('nota-p1-privada' in v::text) > 0 or position('nota-p2-privada' in v::text) > 0),
  'no shared projection carries a note''s text');
select pg_temp.check((select bool_and(n = 1) from (select count(distinct v) as n from seen group by fn) d),
  'each projection is the same for the member, the author and the admin');
select pg_temp.check((select bool_and(position('0d000000-0000-4000-8000-0000000000f1' in v::text) > 0) from seen),
  'P1 — the post with a note — is in every projection (the checks above are not vacuous)');

-- The profile view shares exactly the 21 public columns and the five things a card is drawn with.
select pg_temp.check((
    select array_agg(k order by k collate "C") from seen, jsonb_object_keys(v->'posts'->0) k where fn = 'profile_A' and caller = 'M'
  ) = array['author', 'author_id', 'background_id', 'business', 'business_id', 'comments_count', 'content', 'created_at',
            'hashtags', 'id', 'image_url', 'is_turismo', 'likes_count', 'poll', 'referenced_article', 'referenced_article_id',
            'reposts_count', 'route_destination_country_id', 'route_origin_country_id', 'route_phrase', 'slides', 'status',
            'text_align', 'title', 'vertical_align', 'youtube_url']::text[],
  'a profile post has exactly the 21 public columns plus author, business, referenced_article, slides and poll');
select pg_temp.check((
    select array_agg(k order by k collate "C") from seen, jsonb_object_keys(v->'reposts'->0->'post') k where fn = 'profile_M' and caller = 'M'
  ) = (select array_agg(k order by k collate "C") from seen, jsonb_object_keys(v->'posts'->0) k where fn = 'profile_A' and caller = 'M'),
  'a reposted post has the same keys');
select pg_temp.check((select jsonb_array_length(jsonb_path_query_first(v, '$.posts[*] ? (@.id == "0d000000-0000-4000-8000-0000000000f1")')->'slides')
                        from seen where fn = 'profile_A' and caller = 'M') = 1,
  'the profile view still draws a post''s slides');

-- ── WRITER ──────────────────────────────────────────────────────────────────────────────────
-- The search projections written from here on (the legacy rows were projected when written).
create temp table search_mark as select coalesce(max(id), 0) as id from public.search_projection_log;
select pg_temp.act('0d000000-0000-4000-8000-0000000000ad');
set local role authenticated;
select public.moderate_post('0d000000-0000-4000-8000-0000000000f4', 'rejected', '  x  ');
reset role;
select pg_temp.check((select note = 'x' and moderated_by = '0d000000-0000-4000-8000-0000000000ad'
                        from public.post_moderation where post_id = '0d000000-0000-4000-8000-0000000000f4'),
  'a rejection is recorded, its note trimmed, the admin as its moderator');
select pg_temp.check((select status = 'rejected' and moderation_note is null and moderated_by is null and moderated_at is null
                        from public.posts where id = '0d000000-0000-4000-8000-0000000000f4'),
  'the post takes the status and none of the decision');
select pg_temp.check((select count(*) = 1 and bool_and(content = 'x')
                        from public.notifications
                       where user_id = '0d000000-0000-4000-8000-0000000000b1' and type = 'post_moderation'
                         and link_path = '/post/0d000000-0000-4000-8000-0000000000f4'),
  'the author is notified once, with the note');
select pg_temp.check((select removed from public.search_projection_log
                       where entity_type = 'post' and entity_id = '0d000000-0000-4000-8000-0000000000f4'
                         and id > (select id from search_mark) order by id desc limit 1),
  'the decision re-projects the post: rejected, it leaves the search index');

select pg_temp.act('0d000000-0000-4000-8000-0000000000ad');
set local role authenticated;
select public.moderate_post('0d000000-0000-4000-8000-0000000000f4', 'approved', null);
reset role;
select pg_temp.check((select note is null from public.post_moderation where post_id = '0d000000-0000-4000-8000-0000000000f4'),
  'a decision without a note clears the previous one');
select pg_temp.check((select not removed from public.search_projection_log
                       where entity_type = 'post' and entity_id = '0d000000-0000-4000-8000-0000000000f4'
                         and id > (select id from search_mark) order by id desc limit 1),
  'approved, it is projected into search again — through the patched function, which reads the record''s time');

-- Only an admin moderates. fin_can_moderate() admits the approvals worker and the finance
-- employee; neither changes a status, rewrites a decision (the same status, a new note) or
-- notifies anyone.
create temp table before_w as
  select (select count(*) from public.notifications) as notifications,
         (select count(*) from public.worker_action_log) as worker_actions,
         (select to_jsonb(pm) from public.post_moderation pm where pm.post_id = '0d000000-0000-4000-8000-0000000000f1') as record;
select pg_temp.act('0d000000-0000-4000-8000-0000000000d1');
set local role authenticated;
select pg_temp.check(pg_temp.sqlstate_of($q$select public.moderate_post('0d000000-0000-4000-8000-0000000000f1', 'rejected', 'nota-w')$q$) = '42501',
  'an approvals worker cannot change a status');
select pg_temp.check(pg_temp.sqlstate_of($q$select public.moderate_post('0d000000-0000-4000-8000-0000000000f1', 'approved', 'nota-w')$q$) = '42501',
  'an approvals worker cannot rewrite a decision, even keeping its status');
reset role;
select pg_temp.act('0d000000-0000-4000-8000-0000000000d4');
set local role authenticated;
select pg_temp.check(pg_temp.sqlstate_of($q$select public.moderate_post('0d000000-0000-4000-8000-0000000000f1', 'approved', 'nota-f')$q$) = '42501',
  'a finance employee cannot moderate');
reset role;
select pg_temp.check((select status from public.posts where id = '0d000000-0000-4000-8000-0000000000f1') = 'approved'
                     and (select count(*) from public.notifications) = (select notifications from before_w)
                     and (select count(*) from public.worker_action_log) = (select worker_actions from before_w)
                     and (select to_jsonb(pm) from public.post_moderation pm where pm.post_id = '0d000000-0000-4000-8000-0000000000f1') = (select record from before_w),
  'the refused calls changed no status, no record, logged nothing and notified no one');

select pg_temp.act('0d000000-0000-4000-8000-0000000000b1');
set local role authenticated;
select pg_temp.check(pg_temp.sqlstate_of($q$select public.moderate_post('0d000000-0000-4000-8000-0000000000f4', 'approved', null)$q$) = '42501',
  'a member cannot moderate');
reset role;

-- ── The record goes with its post ───────────────────────────────────────────────────────────
select pg_temp.act('0d000000-0000-4000-8000-0000000000a1');
set local role authenticated;
delete from public.posts where id = '0d000000-0000-4000-8000-0000000000f2';
reset role;
select pg_temp.check(not exists (select 1 from public.post_moderation where post_id = '0d000000-0000-4000-8000-0000000000f2'),
  'deleting a post deletes its record');

do $$ begin raise notice 'ALL POST MODERATION PRIVACY TESTS PASSED'; end $$;
rollback;
