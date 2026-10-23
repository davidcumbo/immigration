-- Specialist profile identity — the rules of 20261023100000_specialist_profile_identity.sql,
-- 20261023101000_specialist_follow_unification.sql and 20261023102000_specialist_public_profile.sql
-- (the owner's decisions 1–8 of 2026-10-22), as executable checks. Runs in BEGIN ... ROLLBACK on a
-- DISPOSABLE database (supabase/tests/run_platform_db_tests.sh), after the three migrations and on
-- the committed rows of post_moderation_legacy_rows.sql.
--
--   ACL        every new and rewritten function: security mode, volatility, grantees, search_path;
--              the triggers are attached; the backups are closed to the client roles
--   LEGACY     what the migrations did to committed rows: the backup, the first mirror, posts.business_id
--   MIRROR     a profile change is the page's identity at once; nobody with a session writes the six columns
--   IDENTITY   decision 8: a profile that owns a page keeps its name and its photo
--   FOLLOW     one relation: user_follows → business_followers and both counters, never back; a block;
--              the writes of business_followers are closed
--   REGISTER   specialist_register: pending, numbered, unverified, the owner's identity, the owner's
--              companions as followers; the refusals; the daily limit
--   UPDATE     specialist_update: only the keys sent, never the status (decision 5); the refusals
--   POLICIES   with row security on: the owner neither inserts nor updates a page directly; an administrator does
--   PUBLIC     public_specialist_profile by either id, null when not public, no contacts; the sitemap lists owners
--   READERS    get_cached_profile_view, hub_analytics, rec_surface_specialists; the bodies the migrations accept again

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

-- ── helpers ────────────────────────────────────────────────────────────────────────────────
create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', 'aal1')::text, true);
end $$;
-- No JWT: the trusted server-side path (a migration, the service role), where every guard steps aside.
create function pg_temp.act_none() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.reg(p_name text, p_id uuid) returns void language plpgsql as $$
begin perform set_config('test.' || p_name, p_id::text, false); end $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
-- SQLSTATE of a statement that is expected to fail.
create function pg_temp.expect_state(p_sql text, p_state text) returns void language plpgsql as $$
declare v text;
begin
  begin
    execute p_sql;
  exception when others then
    v := sqlstate;
  end;
  if v is null then raise exception 'EXPECTED STATE % for: %', p_state, p_sql; end if;
  if v <> p_state then raise exception 'WRONG STATE % wanted % for: %', v, p_state, p_sql; end if;
end $$;
-- The refusal of an RPC: its hint (what the browser translates) and its SQLSTATE.
create function pg_temp.expect_hint(p_sql text, p_hint text, p_state text default '22023') returns void language plpgsql as $$
declare v_hint text; v_state text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_hint = pg_exception_hint, v_state = returned_sqlstate;
  end;
  if v_state is null then raise exception 'EXPECTED REFUSAL % for: %', p_hint, p_sql; end if;
  if v_state <> p_state or v_hint is distinct from p_hint then
    raise exception 'WRONG REFUSAL % "%" wanted % "%" for: %', v_state, coalesce(v_hint, ''), p_state, p_hint, p_sql;
  end if;
end $$;
-- Rows a statement touched (0 when row security leaves it nothing).
create function pg_temp.rows_of(p_sql text) returns integer language plpgsql as $$
declare n integer;
begin execute p_sql; get diagnostics n = row_count; return n; end $$;
create function pg_temp.keys_of(p jsonb) returns text[] language sql immutable as $$
  select array_agg(k order by k) from jsonb_object_keys(p) k
$$;
create function pg_temp.has_keys(p jsonb, p_keys text[]) returns boolean language sql immutable as $$
  select jsonb_typeof(p) = 'object' and not exists (select 1 from unnest(p_keys) k where not (p ? k))
$$;
create function pg_temp.grantees(p_oid oid) returns text[] language sql stable as $$
  select array_agg(distinct coalesce(r.rolname, 'public') order by coalesce(r.rolname, 'public'))
    from pg_proc p
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    left join pg_roles r on r.oid = a.grantee
   where p.oid = p_oid and a.privilege_type = 'EXECUTE'
$$;
-- One function: security mode, volatility, the EXECUTE grantees, a pinned search_path.
create function pg_temp.fn_is(p_sig text, p_definer boolean, p_grantees text[], p_path boolean, p_vol text) returns void language plpgsql as $$
declare v_oid oid; v_def boolean; v_vol text; v_acl text[]; v_path boolean;
begin
  v_oid := to_regprocedure(p_sig)::oid;
  if v_oid is null then raise exception 'MISSING FUNCTION %', p_sig; end if;
  select p.prosecdef, p.provolatile::text, pg_temp.grantees(p.oid),
         exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search_path=%pg_catalog%')
    into v_def, v_vol, v_acl, v_path
    from pg_proc p where p.oid = v_oid;
  if v_def is distinct from p_definer then raise exception 'SECURITY of % is definer=% wanted %', p_sig, v_def, p_definer; end if;
  if v_vol is distinct from p_vol then raise exception 'VOLATILITY of % is % wanted %', p_sig, v_vol, p_vol; end if;
  if v_acl is distinct from p_grantees then raise exception 'ACL of % is % wanted %', p_sig, v_acl, p_grantees; end if;
  if p_path and v_path is not true then raise exception 'SEARCH_PATH of % is not pinned', p_sig; end if;
end $$;

-- Fixture makers. They run as postgres with no JWT: the trusted path, where the moderation, verification
-- and identity guards step aside — exactly how a migration or the service role writes.
create function pg_temp.usr(p_key text, p_name text, p_avatar text default null, p_role text default 'user') returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid(); v_mail text;
begin
  v_mail := lower(p_key) || '-' || left(v::text, 8) || '@specialist-test.invalid';
  insert into auth.users (id, email) values (v, v_mail);
  insert into public.profiles (id, full_name, username, avatar_url, email, role) values (v, p_name, lower(p_key) || '_user', p_avatar, v_mail, p_role);
  perform pg_temp.reg(p_key, v);
  return v;
end $$;
-- A page as the ones that existed before the release: written with an identity of its own, a day old.
create function pg_temp.page(p_key text, p_owner text, p_status text, p_name text, p_deactivated timestamptz default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.business_profiles (owner_id, business_name, name, status, categories, deactivated_until, updated_at)
  values (pg_temp.id(p_owner), p_name, p_name, p_status, array['lawyer'], p_deactivated, now() - interval '1 day')
  returning id into v;
  perform pg_temp.reg(p_key, v);
  return v;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- OW owns P (active). PO owns PP (pending). DO owns PD (deactivated for a day). BO, banned, owns PB.
-- XO, a deactivated account, owns PX. UN owns PU. OR owns PR and loses the account. FA, FB and ST are
-- members. NP is a complete member who registers; NA has no photo, NW a blank one and NN no name; NV is
-- refused every way; DI writes a page directly. AD is an administrator. P has two reviews.
select pg_temp.act_none();
do $$
begin
  perform pg_temp.usr('OW', 'Olga Wander', '/media/avatars/ow.png');
  perform pg_temp.usr('PO', 'Pedro Oliveira', '/media/avatars/po.png');
  perform pg_temp.usr('DO', 'Dulce Ortiz', '/media/avatars/do.png');
  perform pg_temp.usr('BO', 'Bento Ortega', '/media/avatars/bo.png');
  perform pg_temp.usr('XO', 'Xavier Ortiz', '/media/avatars/xo.png');
  perform pg_temp.usr('UN', 'Ulisses Neto', '/media/avatars/un.png');
  perform pg_temp.usr('OR', 'Orlando Removido', '/media/avatars/or.png');
  perform pg_temp.usr('FA', 'Filipa Alves', '/media/avatars/fa.png');
  perform pg_temp.usr('FB', 'Fabio Brito', '/media/avatars/fb.png');
  perform pg_temp.usr('ST', 'Sara Torres', '/media/avatars/st.png');
  perform pg_temp.usr('NP', 'Nuno Pires', '/media/avatars/np.png');
  perform pg_temp.usr('NA', 'Nadia Alves', null);
  perform pg_temp.usr('NW', 'Nina Branca', ' ');
  perform pg_temp.usr('NN', null, '/media/avatars/nn.png');
  perform pg_temp.usr('NV', 'Vera Nunes', '/media/avatars/nv.png');
  perform pg_temp.usr('DI', 'Dina Inserida', '/media/avatars/di.png');
  perform pg_temp.usr('AD', 'Admin Ana', '/media/avatars/ad.png', 'admin');
  update public.profiles set bio = 'Bio do Nuno', poster_url = '/media/posters/np.png', profession = 'Advogado' where id = pg_temp.id('NP');
  update public.profiles set is_banned = true where id = pg_temp.id('BO');
  update public.profiles set status = 'deactivated' where id = pg_temp.id('XO');
  perform set_config('test.CONT', (select id::text from public.continents where name = 'Europa'), false);
  perform set_config('test.PT', '00000000-0000-0000-0000-00000000c0a1', false);
  perform set_config('test.AO', '00000000-0000-0000-0000-00000000c0a0', false);
  perform pg_temp.page('P', 'OW', 'active', 'Página antiga');
  perform pg_temp.page('PP', 'PO', 'pending', 'Página pendente');
  perform pg_temp.page('PD', 'DO', 'active', 'Página desactivada', now() + interval '1 day');
  perform pg_temp.page('PB', 'BO', 'active', 'Página de conta banida');
  perform pg_temp.page('PX', 'XO', 'active', 'Página de conta desactivada');
  perform pg_temp.page('PU', 'UN', 'active', 'Página do Ulisses');
  perform pg_temp.page('PR', 'OR', 'active', 'Página do Orlando');
  insert into public.reviews (business_id, user_id, rating) values (pg_temp.id('P'), pg_temp.id('FA'), 4), (pg_temp.id('P'), pg_temp.id('FB'), 5);
end $$;

-- ── ACL ────────────────────────────────────────────────────────────────────────────────────
do $$
declare
  r record;
  g_public text[] := array['anon', 'authenticated', 'postgres', 'service_role'];
  g_client text[] := array['authenticated', 'postgres', 'service_role'];
  g_service text[] := array['postgres', 'service_role'];
  t text;
begin
  for r in select * from (values
    -- the RPCs of a member
    ('public.specialist_register(text[],uuid,uuid,text,text,text)', 'v', 'client', true),
    ('public.specialist_update(jsonb)', 'v', 'client', true),
    -- the readers (get_cached_profile_view stays SECURITY INVOKER: the viewer's own row security)
    ('public.get_cached_profile_view(uuid)', 's', 'client', false),
    ('public.hub_analytics()', 's', 'client', true),
    ('public.rec_surface_specialists(integer,integer)', 's', 'client', true),
    -- the anonymous surface
    ('public.public_specialist_profile(uuid)', 's', 'public', true),
    ('public.public_sitemap_data()', 's', 'public', true),
    -- internal: the projection, the mirror, the guards, the validator, the follow mirror
    ('public.specialist_identity_of(uuid)', 's', 'service', true),
    ('public.specialist_identity_from_profile(uuid)', 'v', 'service', true),
    ('public.profiles_mirror_specialist_identity()', 'v', 'service', true),
    ('public.business_profiles_identity_guard()', 'v', 'service', true),
    ('public.business_profiles_orphaned()', 'v', 'service', true),
    ('public.profiles_specialist_identity_required()', 'v', 'service', true),
    ('public.specialist_validate_patch(jsonb)', 's', 'service', false),
    ('public.user_follows_mirror_page()', 'v', 'service', true),
    ('public.business_profiles_mirror_followers()', 'v', 'service', true)
  ) as t(sig, vol, kind, definer) loop
    perform pg_temp.fn_is(r.sig, r.definer, case r.kind when 'public' then g_public when 'client' then g_client else g_service end, true, r.vol);
  end loop;

  perform pg_temp.check(exists (select 1 from pg_trigger where tgname = 'profiles_mirror_specialist_identity' and tgrelid = 'public.profiles'::regclass and tgtype & 2 = 0),
    'the mirror is an AFTER trigger on profiles');
  perform pg_temp.check(exists (select 1 from pg_trigger where tgname = 'profiles_specialist_identity_required' and tgrelid = 'public.profiles'::regclass and tgtype & 2 = 2),
    'decision 8 is a BEFORE trigger on profiles');
  perform pg_temp.check(exists (select 1 from pg_trigger where tgname = 'profiles_normalize_full_name' and tgrelid = 'public.profiles'::regclass)
                    and 'profiles_normalize_full_name' < 'profiles_specialist_identity_required',
    'and judges the name after profiles_normalize_full_name (triggers fire in name order)');
  perform pg_temp.check(exists (select 1 from pg_trigger where tgname = 'business_profiles_identity_guard' and tgrelid = 'public.business_profiles'::regclass and tgtype & 2 = 2),
    'the identity guard is a BEFORE trigger on business_profiles');
  perform pg_temp.check(exists (select 1 from pg_trigger where tgname = 'business_profiles_orphaned' and tgrelid = 'public.business_profiles'::regclass and tgtype & 2 = 0),
    'a page losing its owner is handled by an AFTER trigger on business_profiles');
  perform pg_temp.check(exists (select 1 from pg_trigger where tgname = 'user_follows_mirror_page' and tgrelid = 'public.user_follows'::regclass),
    'user_follows mirrors into business_followers');
  perform pg_temp.check(exists (select 1 from pg_trigger where tgname = 'business_profiles_mirror_followers' and tgrelid = 'public.business_profiles'::regclass),
    'a new page receives its owner''s companions');

  -- The backups: row security on, no policy, nothing for the client roles.
  foreach t in array array['business_profiles_identity_backup_20261023', 'posts_business_id_backup_20261023',
                           'reviews_ownerless_page_backup_20261023', 'business_followers_backup_20261023'] loop
    perform pg_temp.check((select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), t || ' has row security on');
    perform pg_temp.check(not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t), t || ' has no policies');
    perform pg_temp.check(not has_table_privilege('anon', 'public.' || t, 'select,insert,update,delete')
                      and not has_table_privilege('authenticated', 'public.' || t, 'select,insert,update,delete'),
      t || ' is closed to anon and authenticated');
  end loop;
end $$;

-- ── LEGACY ─────────────────────────────────────────────────────────────────────────────────
-- post_moderation_legacy_rows.sql committed, before the migrations, the page 'Loja da Ana' (…bb) of
-- Ana Autora (…a1, no photo, no bio), her page post 'Segundo' (…f2) and the page follow of Dalila
-- (…b9), whom Ana blocked afterwards: the committed rows the migrations touched.
do $$ begin
  perform pg_temp.check((select business_name = 'Loja da Ana' from public.business_profiles_identity_backup_20261023 where id = '0d000000-0000-4000-8000-0000000000bb'),
    'the backup holds the page as it was');
  perform pg_temp.check(not exists (select 1 from public.user_follows where follower_id = '0d000000-0000-4000-8000-0000000000b9' and followed_id = '0d000000-0000-4000-8000-0000000000a1'),
    'a page follow across a block did not become a companion relation');
  perform pg_temp.check(not exists (select 1 from public.business_followers where business_id = '0d000000-0000-4000-8000-0000000000bb' and user_id = '0d000000-0000-4000-8000-0000000000b9')
                    and (select followers_count = 0 from public.business_profiles where id = '0d000000-0000-4000-8000-0000000000bb'),
    'and the rebuild dropped the page follow with its count');
  perform pg_temp.check(exists (select 1 from public.business_followers_backup_20261023 where business_id = '0d000000-0000-4000-8000-0000000000bb' and user_id = '0d000000-0000-4000-8000-0000000000b9'),
    'the backup keeps it');
  perform pg_temp.check((select business_name = 'Ana Autora' and name = 'Ana Autora' and logo_url is null and bio is null
                           from public.business_profiles where id = '0d000000-0000-4000-8000-0000000000bb'),
    'the first mirror made the page its owner''s profile');
  perform pg_temp.check((select business_id is null from public.posts where id = '0d000000-0000-4000-8000-0000000000f2'),
    'a page post became the person''s post');
  perform pg_temp.check((select business_id = '0d000000-0000-4000-8000-0000000000bb' from public.posts_business_id_backup_20261023 where post_id = '0d000000-0000-4000-8000-0000000000f2'),
    'the post''s page is in the backup');
end $$;

-- ── MIRROR ─────────────────────────────────────────────────────────────────────────────────
-- P was written on the trusted path with an identity of its own; the server's own mirror is what
-- the migration ran once for every page.
select pg_temp.act_none();
select public.specialist_identity_from_profile(pg_temp.id('OW'));
select pg_temp.check((select business_name = 'Olga Wander' and name = 'Olga Wander' and logo_url = '/media/avatars/ow.png'
                         and cover_url is null and cover_background_id is null and bio is null
                        from public.business_profiles where id = pg_temp.id('P')),
  'specialist_identity_from_profile projects the profile onto the page');
update public.business_profiles set updated_at = now() - interval '1 day' where id = pg_temp.id('P');
-- The owner edits the profile: the page follows at once, and its updated_at moves.
select pg_temp.act('OW'); set local role authenticated;
update public.profiles set avatar_url = '/media/avatars/ow-2.png', poster_url = '/media/posters/ow.png', bio = 'Advogada de imigração' where id = pg_temp.id('OW');
reset role;
select pg_temp.check((select logo_url = '/media/avatars/ow-2.png' and cover_url = '/media/posters/ow.png' and cover_background_id is null
                         and bio = 'Advogada de imigração' and updated_at = now()
                        from public.business_profiles where id = pg_temp.id('P')),
  'the owner''s photo, cartaz and bio reach the page at once, and updated_at moves');
select pg_temp.act('OW'); set local role authenticated;
update public.profiles set full_name = 'olga WANDER lima', poster_url = null, poster_background_id = 'aurora' where id = pg_temp.id('OW');
reset role;
select pg_temp.check((select business_name = 'Olga Wander Lima' and name = 'Olga Wander Lima' and cover_url is null and cover_background_id = 'aurora'
                        from public.business_profiles where id = pg_temp.id('P')),
  'the page shows the normalized name and a chosen background');
-- Without a name (only the server can leave a page owner without one), the page carries the username.
select pg_temp.act_none();
update public.profiles set full_name = '' where id = pg_temp.id('UN');
select pg_temp.check((select business_name = 'un_user' and name = 'un_user' from public.business_profiles where id = pg_temp.id('PU')),
  'without a name the page carries the username');
update public.profiles set full_name = 'Ulisses Neto' where id = pg_temp.id('UN');

-- Nobody with a session writes the six columns: not the owner, not an administrator.
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.expect_state(format($q$update public.business_profiles set business_name = 'Outro nome' where id = %L$q$, pg_temp.id('P')), '42501');
select pg_temp.expect_state(format($q$update public.business_profiles set name = 'Outro nome' where id = %L$q$, pg_temp.id('P')), '42501');
select pg_temp.expect_state(format($q$update public.business_profiles set logo_url = '/media/x.png' where id = %L$q$, pg_temp.id('P')), '42501');
select pg_temp.expect_state(format($q$update public.business_profiles set cover_url = '/media/x.png' where id = %L$q$, pg_temp.id('P')), '42501');
select pg_temp.expect_state(format($q$update public.business_profiles set cover_background_id = 'nebula' where id = %L$q$, pg_temp.id('P')), '42501');
select pg_temp.expect_state(format($q$update public.business_profiles set bio = 'Outra bio' where id = %L$q$, pg_temp.id('P')), '42501');
-- A professional column is not an identity column (row security is off in this database: the
-- statement reaches the row; the POLICIES section turns it on).
update public.business_profiles set address = 'Rua da Prata 1' where id = pg_temp.id('P');
reset role;
select pg_temp.check((select address = 'Rua da Prata 1' and business_name = 'Olga Wander Lima' from public.business_profiles where id = pg_temp.id('P')),
  'the guard watches the six identity columns only');
select pg_temp.act('AD'); set local role authenticated;
select pg_temp.expect_state(format($q$update public.business_profiles set business_name = 'Nome do administrador' where id = %L$q$, pg_temp.id('P')), '42501');
reset role;
-- The trusted path writes them, as a migration does.
select pg_temp.act_none();
update public.business_profiles set bio = 'Escrito pelo servidor' where id = pg_temp.id('P');
select pg_temp.check((select bio = 'Escrito pelo servidor' from public.business_profiles where id = pg_temp.id('P')),
  'the trusted path (no session) may write the identity');
select public.specialist_identity_from_profile(pg_temp.id('OW'));
-- A page written with a session is its owner's profile whatever was sent: pending, unverified, numbered.
select pg_temp.act('DI'); set local role authenticated;
insert into public.business_profiles (owner_id, business_name, name, logo_url, bio, status, is_verified)
values (pg_temp.id('DI'), 'Nome enviado', 'Nome enviado', '/media/x.png', 'bio enviada', 'active', true);
reset role;
select pg_temp.check((select business_name = 'Dina Inserida' and name = 'Dina Inserida' and logo_url = '/media/avatars/di.png' and bio is null
                         and status = 'pending' and not is_verified and public_id like 'EDXIMMIG-USR-%'
                        from public.business_profiles where owner_id = pg_temp.id('DI')),
  'a page written with a session is its owner''s profile, pending, unverified and numbered, whatever was sent');

-- ── IDENTITY (decision 8) ──────────────────────────────────────────────────────────────────
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.expect_hint(format($q$update public.profiles set avatar_url = null where id = %L$q$, pg_temp.id('OW')), 'specialist_identity_required', '42501');
select pg_temp.expect_hint(format($q$update public.profiles set avatar_url = '' where id = %L$q$, pg_temp.id('OW')), 'specialist_identity_required', '42501');
select pg_temp.expect_hint(format($q$update public.profiles set avatar_url = '   ' where id = %L$q$, pg_temp.id('OW')), 'specialist_identity_required', '42501');
select pg_temp.expect_hint(format($q$update public.profiles set full_name = '' where id = %L$q$, pg_temp.id('OW')), 'specialist_identity_required', '42501');
select pg_temp.expect_hint(format($q$update public.profiles set full_name = '   ' where id = %L$q$, pg_temp.id('OW')), 'specialist_identity_required', '42501');
select pg_temp.expect_hint(format($q$update public.profiles set full_name = null where id = %L$q$, pg_temp.id('OW')), 'specialist_identity_required', '42501');
update public.profiles set bio = 'Bio nova' where id = pg_temp.id('OW');
reset role;
select pg_temp.check((select full_name = 'Olga Wander Lima' and avatar_url = '/media/avatars/ow-2.png' and bio = 'Bio nova' from public.profiles where id = pg_temp.id('OW')),
  'a page owner keeps name and photo and still edits the rest');
-- The owner of a pending page too.
select pg_temp.act('PO'); set local role authenticated;
select pg_temp.expect_hint(format($q$update public.profiles set avatar_url = null where id = %L$q$, pg_temp.id('PO')), 'specialist_identity_required', '42501');
reset role;
-- A member without a page clears the photo freely.
select pg_temp.act('FA'); set local role authenticated;
update public.profiles set avatar_url = null where id = pg_temp.id('FA');
reset role;
select pg_temp.check((select avatar_url is null from public.profiles where id = pg_temp.id('FA')), 'a member without a page may clear the photo');
update public.profiles set avatar_url = '/media/avatars/fa.png' where id = pg_temp.id('FA');

-- ── FOLLOW ─────────────────────────────────────────────────────────────────────────────────
do $$ begin
  perform pg_temp.check(not has_table_privilege('authenticated', 'public.business_followers', 'insert')
                    and not has_table_privilege('authenticated', 'public.business_followers', 'delete'),
    'authenticated lost INSERT and DELETE on business_followers');
  perform pg_temp.check(has_table_privilege('authenticated', 'public.business_followers', 'select'), 'authenticated keeps SELECT on business_followers');
  perform pg_temp.check(not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'business_followers'
                                     and policyname in ('Users follow as themselves', 'Users unfollow their own follow', 'compliance_gate_insert_business_followers')),
    'the three write policies of business_followers are gone');
  perform pg_temp.check(exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'business_followers' and policyname = 'Followers are visible to signed-in users'),
    'the select policy stays');
  perform pg_temp.check(not has_table_privilege('authenticated', 'public.user_follows', 'insert,update,delete'), 'user_follows takes no direct writes');
end $$;
select pg_temp.act('FA'); set local role authenticated;
select pg_temp.expect_state(format($q$insert into public.business_followers (business_id, user_id) values (%L, %L)$q$, pg_temp.id('P'), pg_temp.id('FA')), '42501');
select pg_temp.expect_state($q$delete from public.business_followers$q$, '42501');
-- Accompanying the person is following the page, at once, with its counter; twice is once.
select public.follow_user(pg_temp.id('OW'));
select public.follow_user(pg_temp.id('OW'));
select public.follow_user(pg_temp.id('NP'));
reset role;
do $$ begin
  perform pg_temp.check((select count(*) = 1 from public.business_followers f where f.business_id = pg_temp.id('P') and f.user_id = pg_temp.id('FA')),
    'follow_user mirrors the page follow once');
  perform pg_temp.check((select followers_count = 1 from public.business_profiles where id = pg_temp.id('P')), 'the page counter follows the mirror');
  perform pg_temp.check((select companions_count = 1 from public.profiles where id = pg_temp.id('OW'))
                    and (select accompanying_count = 2 from public.profiles where id = pg_temp.id('FA')), 'the companion counters move');
  perform pg_temp.check((select count(*) = 1 from public.business_followers f where f.user_id = pg_temp.id('FA')),
    'accompanying a member without a page mirrors nothing');
end $$;
-- The server path (a migration, the service role) writes user_follows directly: mirrored the same way.
select pg_temp.act_none();
insert into public.user_follows (follower_id, followed_id) values (pg_temp.id('FB'), pg_temp.id('OW'));
select pg_temp.check((select count(*) = 2 from public.business_followers where business_id = pg_temp.id('P'))
                 and (select followers_count = 2 from public.business_profiles where id = pg_temp.id('P')),
  'a direct insert into user_follows is mirrored too');
-- One direction only: a mirror row written on the server path makes no companion.
insert into public.business_followers (business_id, user_id) values (pg_temp.id('P'), pg_temp.id('ST'));
select pg_temp.check(not exists (select 1 from public.user_follows where follower_id = pg_temp.id('ST') and followed_id = pg_temp.id('OW')),
  'business_followers never writes user_follows');
delete from public.business_followers where business_id = pg_temp.id('P') and user_id = pg_temp.id('ST');
-- Unfollowing removes the mirror; a block removes both.
select pg_temp.act('FA'); set local role authenticated;
select public.unfollow_user(pg_temp.id('OW'));
reset role;
select pg_temp.check(not exists (select 1 from public.business_followers where business_id = pg_temp.id('P') and user_id = pg_temp.id('FA'))
                 and (select followers_count = 1 from public.business_profiles where id = pg_temp.id('P')),
  'unfollow_user removes the page follow and its count');
select pg_temp.act('FB'); set local role authenticated;
select public.block_user(pg_temp.id('OW'));
reset role;
select pg_temp.check(not exists (select 1 from public.user_follows where follower_id = pg_temp.id('FB') and followed_id = pg_temp.id('OW'))
                 and not exists (select 1 from public.business_followers where business_id = pg_temp.id('P') and user_id = pg_temp.id('FB'))
                 and (select followers_count = 0 from public.business_profiles where id = pg_temp.id('P'))
                 and (select companions_count = 0 from public.profiles where id = pg_temp.id('OW')),
  'a block removes the companion relation and the page follow with it');

-- ── REGISTER ───────────────────────────────────────────────────────────────────────────────
-- No anonymous specialist (decision 8): a name and a photo first.
select pg_temp.act('NA'); set local role authenticated;
select pg_temp.expect_hint($q$select public.specialist_register(array['lawyer'], pg_temp.id('CONT'), pg_temp.id('PT'), 'Rua', null, null)$q$, 'profile_incomplete');
reset role;
select pg_temp.act('NN'); set local role authenticated;
select pg_temp.expect_hint($q$select public.specialist_register(array['lawyer'], pg_temp.id('CONT'), pg_temp.id('PT'), 'Rua', null, null)$q$, 'profile_incomplete');
reset role;
-- A blank photo is no photo.
select pg_temp.act('NW'); set local role authenticated;
select pg_temp.expect_hint($q$select public.specialist_register(array['lawyer'], pg_temp.id('CONT'), pg_temp.id('PT'), 'Rua', null, null)$q$, 'profile_incomplete');
reset role;
-- Nobody without a session.
select pg_temp.act_none(); set local role anon;
select pg_temp.expect_state($q$select public.specialist_register(array['lawyer'], pg_temp.id('CONT'), pg_temp.id('PT'), null, null, null)$q$, '42501');
reset role;
set local role authenticated;
select pg_temp.expect_state($q$select public.specialist_register(array['lawyer'], pg_temp.id('CONT'), pg_temp.id('PT'), null, null, null)$q$, '42501');
reset role;
-- The registration: born pending, numbered by the trigger, unverified, as the owner's profile, with the
-- companions the owner already had as followers; the professional fields are the trimmed input.
select pg_temp.act('NP'); set local role authenticated;
select set_config('test.reg', public.specialist_register(array['lawyer', 'lawyer', 'notary'], pg_temp.id('CONT'), pg_temp.id('PT'),
                                                         '  Rua Augusta 10  ', '  NUNO@Exemplo.PT ', ' +351 912 345 678 ')::text, false);
reset role;
select set_config('test.PN', current_setting('test.reg')::jsonb ->> 'id', false);
do $$ begin
  perform pg_temp.check(current_setting('test.reg')::jsonb ->> 'status' = 'pending' and pg_temp.keys_of(current_setting('test.reg')::jsonb) = array['id', 'status'],
    'specialist_register answers {id, status}');
  perform pg_temp.check((select b.owner_id = pg_temp.id('NP') and b.status = 'pending' and b.is_verified = false and b.public_id like 'EDXIMMIG-USR-%'
                            and b.business_name = 'Nuno Pires' and b.name = 'Nuno Pires' and b.logo_url = '/media/avatars/np.png'
                            and b.cover_url = '/media/posters/np.png' and b.cover_background_id is null and b.bio = 'Bio do Nuno'
                            and b.categories = array['lawyer', 'notary'] and b.continent_id = pg_temp.id('CONT') and b.country_id = pg_temp.id('PT')
                            and b.address = 'Rua Augusta 10' and b.email = 'NUNO@Exemplo.PT' and b.phone = '+351 912 345 678'
                          from public.business_profiles b where b.id = pg_temp.id('PN')),
    'the page: pending, unverified, numbered, the owner''s identity, the professional fields trimmed, the categories distinct');
  perform pg_temp.check((select count(*) = 1 from public.business_followers f where f.business_id = pg_temp.id('PN') and f.user_id = pg_temp.id('FA'))
                    and (select followers_count = 1 from public.business_profiles where id = pg_temp.id('PN')),
    'whoever already accompanied the person follows the new page');
end $$;
select pg_temp.act('NP'); set local role authenticated;
select pg_temp.expect_hint($q$select public.specialist_register(array['lawyer'], pg_temp.id('CONT'), pg_temp.id('PT'), null, null, null)$q$, 'already_registered');
reset role;
-- The refusals, none of which leaves a page.
select pg_temp.act('NV'); set local role authenticated;
select pg_temp.expect_hint($q$select public.specialist_register(array[]::text[], pg_temp.id('CONT'), pg_temp.id('PT'), null, null, null)$q$, 'invalid_categories');
select pg_temp.expect_hint($q$select public.specialist_register(array['lawyer', 'not a key'], pg_temp.id('CONT'), pg_temp.id('PT'), null, null, null)$q$, 'invalid_categories');
select pg_temp.expect_hint($q$select public.specialist_register(array['lawyer'], null, pg_temp.id('PT'), null, null, null)$q$, 'invalid_location');
select pg_temp.expect_hint($q$select public.specialist_register(array['lawyer'], pg_temp.id('CONT'), gen_random_uuid(), null, null, null)$q$, 'invalid_location');
select pg_temp.expect_hint($q$select public.specialist_register(array['lawyer'], pg_temp.id('CONT'), pg_temp.id('PT'), null, 'sem-arroba', null)$q$, 'invalid_contact');
select pg_temp.expect_hint($q$select public.specialist_register(array['lawyer'], pg_temp.id('CONT'), pg_temp.id('PT'), null, null, 'telefone')$q$, 'invalid_contact');
reset role;
select pg_temp.check(not exists (select 1 from public.business_profiles where owner_id = pg_temp.id('NV')), 'a refused registration leaves no page');
-- The daily budget: 5 attempts, counted by rec_rate_limit inside the same transaction — a refused
-- attempt rolls its own count back with it, so the budget is spent here through the limiter, as
-- five completed calls would spend it. The sixth is throttled.
do $$ begin for i in 1 .. 5 loop perform public.rec_rate_limit('specialist_register', 5, 86400); end loop; end $$;
set local role authenticated;
select pg_temp.expect_hint($q$select public.specialist_register(array['lawyer'], pg_temp.id('CONT'), pg_temp.id('PT'), null, null, null)$q$, 'rate_limited', '53400');
reset role;

-- ── UPDATE ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('NP'); set local role authenticated;
select set_config('test.upd', public.specialist_update('{"address": "  Rua Nova 1  ", "phone": "", "categories": ["notary", "notary", "lawyer"]}'::jsonb)::text, false);
reset role;
do $$ declare r jsonb := current_setting('test.upd')::jsonb; begin
  perform pg_temp.check(pg_temp.keys_of(r) = array['address', 'admin_message', 'categories', 'category', 'continent_id', 'country_id', 'deactivated_until',
                                                   'email', 'id', 'is_verified', 'owner_id', 'phone', 'public_id', 'status'],
    'specialist_update answers the 14 SPECIALIST_SUMMARY_COLUMNS keys');
  perform pg_temp.check(r ->> 'address' = 'Rua Nova 1' and r -> 'phone' = 'null'::jsonb and r -> 'categories' = '["notary", "lawyer"]'::jsonb
                    and r ->> 'email' = 'NUNO@Exemplo.PT' and r ->> 'status' = 'pending' and (r ->> 'id')::uuid = pg_temp.id('PN'),
    'only the keys sent change: address trimmed, phone emptied, categories distinct in order; email and status kept');
  perform pg_temp.check((select updated_at = now() from public.business_profiles where id = pg_temp.id('PN')), 'updated_at moves');
end $$;
-- Decision 5: editing never touches the status — of an active page either.
select pg_temp.act_none();
update public.business_profiles set status = 'active' where id = pg_temp.id('PN');
select pg_temp.act('NP'); set local role authenticated;
select pg_temp.check((public.specialist_update('{"country_id": "00000000-0000-0000-0000-00000000C0A0"}'::jsonb) ->> 'status') = 'active',
  'an active page stays active through an edit');
select pg_temp.check((select country_id = pg_temp.id('AO') from public.business_profiles where id = pg_temp.id('PN')), 'a country id is matched whatever its case');
select pg_temp.check(pg_temp.keys_of(public.specialist_update('{}'::jsonb)) is not null, 'an empty patch is a no-op that answers the summary');
-- The refusals: every one leaves the page as it was.
select pg_temp.expect_hint($q$select public.specialist_update('{"status": "active"}'::jsonb)$q$, 'invalid_patch');
select pg_temp.expect_hint($q$select public.specialist_update('{"address": "x", "business_name": "y"}'::jsonb)$q$, 'invalid_patch');
select pg_temp.expect_hint($q$select public.specialist_update('[]'::jsonb)$q$, 'invalid_patch');
select pg_temp.expect_hint($q$select public.specialist_update(null)$q$, 'invalid_patch');
select pg_temp.expect_hint($q$select public.specialist_update('{"categories": []}'::jsonb)$q$, 'invalid_categories');
select pg_temp.expect_hint($q$select public.specialist_update('{"categories": ["aaa", "bbb", "ccc", "ddd", "eee", "fff"]}'::jsonb)$q$, 'invalid_categories');
select pg_temp.expect_hint($q$select public.specialist_update('{"categories": "lawyer"}'::jsonb)$q$, 'invalid_categories');
select pg_temp.expect_hint($q$select public.specialist_update('{"continent_id": "not-a-uuid"}'::jsonb)$q$, 'invalid_location');
select pg_temp.expect_hint(format($q$select public.specialist_update('{"address": "%s"}'::jsonb)$q$, repeat('a', 201)), 'invalid_location');
select pg_temp.expect_hint($q$select public.specialist_update('{"email": "sem-arroba"}'::jsonb)$q$, 'invalid_contact');
select pg_temp.expect_hint($q$select public.specialist_update('{"phone": "12"}'::jsonb)$q$, 'invalid_contact');
reset role;
select pg_temp.check((select address = 'Rua Nova 1' and categories = array['notary', 'lawyer'] and status = 'active' and email = 'NUNO@Exemplo.PT'
                        from public.business_profiles where id = pg_temp.id('PN')), 'a refused patch changes nothing');
-- Without a page, or without a session: refused.
select pg_temp.act('NV'); set local role authenticated;
select pg_temp.expect_state($q$select public.specialist_update('{"address": "x"}'::jsonb)$q$, '42501');
reset role;
select pg_temp.act_none(); set local role anon;
select pg_temp.expect_state($q$select public.specialist_update('{"address": "x"}'::jsonb)$q$, '42501');
reset role;
-- The hourly budget (60 completed edits), spent through the limiter as above: the next edit is throttled.
select pg_temp.act('NP');
do $$ begin for i in 1 .. 60 loop perform public.rec_rate_limit('specialist_update', 60, 3600); end loop; end $$;
set local role authenticated;
select pg_temp.expect_hint($q$select public.specialist_update('{"address": "x"}'::jsonb)$q$, 'rate_limited', '53400');
reset role;

-- ── POLICIES ───────────────────────────────────────────────────────────────────────────────
-- Row security is off in this database (platform_local_shim.sql); on, as production runs it, the
-- policies alone decide: no INSERT policy is left, and UPDATE is an administrator's.
do $$ begin
  perform pg_temp.check(not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'business_profiles' and cmd = 'INSERT'),
    'no INSERT policy remains on business_profiles');
  perform pg_temp.check((select qual ~ 'is_admin' and qual !~ 'owner_id' and with_check ~ 'is_admin' and with_check !~ 'owner_id'
                           from pg_policies where schemaname = 'public' and tablename = 'business_profiles' and policyname = 'business_profiles_update'),
    'business_profiles_update is an administrator''s policy');
  perform pg_temp.check(has_table_privilege('authenticated', 'public.business_profiles', 'insert') and has_table_privilege('authenticated', 'public.business_profiles', 'update'),
    'the table grants are untouched (the staff console writes directly)');
end $$;
alter table public.business_profiles enable row level security;
create policy t_bp_select on public.business_profiles for select using (true);
select pg_temp.act('NV'); set local role authenticated;
select pg_temp.expect_state(format($q$insert into public.business_profiles (owner_id, status) values (%L, 'pending')$q$, pg_temp.id('NV')), '42501');
reset role;
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.check(pg_temp.rows_of(format($q$update public.business_profiles set address = 'Rua do dono' where id = %L$q$, pg_temp.id('P'))) = 0,
  'the owner''s direct UPDATE reaches no row');
reset role;
select pg_temp.check((select address = 'Rua da Prata 1' from public.business_profiles where id = pg_temp.id('P')), 'and changes nothing');
select pg_temp.act('AD'); set local role authenticated;
select pg_temp.check(pg_temp.rows_of(format($q$update public.business_profiles set status = 'pending', deactivated_until = now() + interval '1 day', deactivation_reason = 'Em revisão' where id = %L$q$, pg_temp.id('P'))) = 1,
  'an administrator''s direct UPDATE (the staff console) reaches the row');
select pg_temp.check(pg_temp.rows_of(format($q$update public.business_profiles set status = 'active', deactivated_until = null, deactivation_reason = null where id = %L$q$, pg_temp.id('P'))) = 1,
  'and may activate it again');
reset role;
drop policy t_bp_select on public.business_profiles;
alter table public.business_profiles disable row level security;

-- ── PUBLIC ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.act_none(); set local role anon;
do $$
declare r jsonb := public.public_specialist_profile(pg_temp.id('P'));
begin
  perform pg_temp.check(r is not null and (r -> 'profile' ->> 'id')::uuid = pg_temp.id('OW') and (r -> 'specialist' ->> 'id')::uuid = pg_temp.id('P')
                    and (r -> 'specialist' ->> 'owner_id')::uuid = pg_temp.id('OW'), 'the page id answers with the owner''s profile');
  perform pg_temp.check(public.public_specialist_profile(pg_temp.id('OW')) = r, 'the owner''s id answers the same');
  perform pg_temp.check(pg_temp.keys_of(r) = array['profile', 'specialist']
                    and pg_temp.keys_of(r -> 'profile') = array['avatar_url', 'bio', 'companions_count', 'country', 'created_at', 'current_city', 'full_name', 'id',
                                                                'poster_background_id', 'poster_url', 'profession']
                    and pg_temp.keys_of(r -> 'specialist') = array['address', 'categories', 'category', 'continent_id', 'country_id', 'has_menu', 'id', 'is_verified',
                                                                   'owner_id', 'public_id', 'rating', 'reviews', 'status'],
    'the envelope: profile + specialist, exactly the contract keys — no email, no phone');
  perform pg_temp.check(r -> 'profile' ->> 'full_name' = 'Olga Wander Lima' and r -> 'profile' ->> 'avatar_url' = '/media/avatars/ow-2.png'
                    and r -> 'profile' ->> 'poster_background_id' = 'aurora' and r -> 'profile' ->> 'bio' = 'Bio nova'
                    and (r -> 'profile' ->> 'companions_count')::int = 0, 'the profile is the person''s');
  perform pg_temp.check(r -> 'specialist' ->> 'status' = 'active' and (r -> 'specialist' ->> 'has_menu')::boolean = false
                    and (r -> 'specialist' ->> 'rating')::numeric = 4.5 and (r -> 'specialist' ->> 'reviews')::int = 2
                    and r -> 'specialist' ->> 'address' = 'Rua da Prata 1' and r -> 'specialist' -> 'categories' = '["lawyer"]'::jsonb,
    'the summary: rating and reviews from the rows, no menu yet');
  -- Not public: a pending page, a deactivated page, a banned or deactivated owner, an unknown id — by either id.
  perform pg_temp.check(public.public_specialist_profile(pg_temp.id('PP')) is null and public.public_specialist_profile(pg_temp.id('PO')) is null, 'a pending page is not public');
  perform pg_temp.check(public.public_specialist_profile(pg_temp.id('PD')) is null and public.public_specialist_profile(pg_temp.id('DO')) is null, 'a deactivated page is not public');
  perform pg_temp.check(public.public_specialist_profile(pg_temp.id('PB')) is null and public.public_specialist_profile(pg_temp.id('BO')) is null, 'a banned owner''s page is not public');
  perform pg_temp.check(public.public_specialist_profile(pg_temp.id('PX')) is null and public.public_specialist_profile(pg_temp.id('XO')) is null, 'a deactivated owner''s page is not public');
  perform pg_temp.check(public.public_specialist_profile(gen_random_uuid()) is null and public.public_specialist_profile(pg_temp.id('FA')) is null,
    'an unknown id or a member without a page answers null');
end $$;
reset role;
-- A pending menu is no menu for a visitor; an active one is. A deactivation that ended is over.
insert into public.interactive_menus (business_id, status) values (pg_temp.id('P'), 'pending');
update public.business_profiles set deactivated_until = now() - interval '1 day' where id = pg_temp.id('PD');
set local role anon;
select pg_temp.check((public.public_specialist_profile(pg_temp.id('P')) -> 'specialist' ->> 'has_menu')::boolean = false, 'a pending menu is no menu for a visitor');
select pg_temp.check(public.public_specialist_profile(pg_temp.id('PD')) is not null, 'a deactivation that ended is over');
reset role;
insert into public.interactive_menus (business_id, status) values (pg_temp.id('P'), 'active');
set local role anon;
select pg_temp.check((public.public_specialist_profile(pg_temp.id('P')) -> 'specialist' ->> 'has_menu')::boolean = true, 'an active menu is a menu');
-- The sitemap lists /profile/<owner>: the owners of the active pages, never a page id, never a pending
-- page, never an owner public_specialist_profile answers null for (a banned or deactivated member).
do $$
declare ids uuid[];
begin
  select array_agg((e ->> 'id')::uuid) into ids from jsonb_array_elements(public.public_sitemap_data() -> 'specialists') e;
  perform pg_temp.check(pg_temp.id('OW') = any (ids) and pg_temp.id('DO') = any (ids), 'the sitemap carries the owners of active pages');
  perform pg_temp.check(not (pg_temp.id('P') = any (ids)) and not (pg_temp.id('PO') = any (ids)) and not (pg_temp.id('PP') = any (ids)),
    'never a page id, never a pending page');
  perform pg_temp.check(not (pg_temp.id('BO') = any (ids)) and not (pg_temp.id('XO') = any (ids)),
    'never a banned or deactivated owner (their profile answers 404)');
  perform pg_temp.check(not exists (select 1 from jsonb_array_elements(public.public_sitemap_data() -> 'specialists') e where not (e ? 'lastmod')),
    'every entry carries lastmod');
end $$;
reset role;

-- ── ORPHAN ─────────────────────────────────────────────────────────────────────────────────
-- The owner's account is deleted: production's FK sets business_profiles.owner_id to null (the
-- statement below is the one the referential action issues). The page is deactivated, its
-- identity cleared, its page follows gone; the companion relation itself is the person's and goes
-- with the profile in production. Nothing public answers for it any more.
select pg_temp.act_none();
insert into public.user_follows (follower_id, followed_id) values (pg_temp.id('ST'), pg_temp.id('OR'));
select pg_temp.check((select followers_count = 1 from public.business_profiles where id = pg_temp.id('PR'))
                 and public.public_specialist_profile(pg_temp.id('PR')) is not null,
  'before: a follower, a public page');
update public.business_profiles set owner_id = null where id = pg_temp.id('PR');
do $$ begin
  perform pg_temp.check((select b.owner_id is null and b.status = 'deactivated' and b.deactivated_until is null and coalesce(b.deactivation_reason, '') <> ''
                            and b.business_name is null and b.name is null and b.logo_url is null
                            and b.cover_url is null and b.cover_background_id is null and b.bio is null
                            and b.updated_at = now()
                          from public.business_profiles b where b.id = pg_temp.id('PR')),
    'a page that lost its owner is deactivated, with a reason, and carries no identity');
  perform pg_temp.check(not exists (select 1 from public.business_followers where business_id = pg_temp.id('PR'))
                    and (select followers_count = 0 from public.business_profiles where id = pg_temp.id('PR')),
    'its page follows and their count are gone');
  perform pg_temp.check(exists (select 1 from public.user_follows where follower_id = pg_temp.id('ST') and followed_id = pg_temp.id('OR')),
    'the companion relation is the person''s, not the page''s');
  perform pg_temp.check(public.public_specialist_profile(pg_temp.id('PR')) is null and public.public_specialist_profile(pg_temp.id('OR')) is null,
    'nothing public answers for it');
  perform pg_temp.check(not exists (select 1 from jsonb_array_elements(public.public_sitemap_data() -> 'specialists') e where (e ->> 'id')::uuid = pg_temp.id('OR')),
    'and the sitemap does not list it');
end $$;
-- A page that keeps its owner is untouched by the trigger (the WHEN clause).
update public.business_profiles set owner_id = pg_temp.id('UN') where id = pg_temp.id('PU');
select pg_temp.check((select status = 'active' and business_name = 'Ulisses Neto' from public.business_profiles where id = pg_temp.id('PU')),
  'a page whose owner stays is not touched');

-- ── READERS ────────────────────────────────────────────────────────────────────────────────
-- Two approved posts by OW, one still tagged with the page (as a legacy row would be): both the person's.
select pg_temp.act_none();
alter table public.posts disable trigger enforce_post_moderation_trg;
insert into public.posts (author_id, business_id, title, content, status)
values (pg_temp.id('OW'), pg_temp.id('P'), 'Com página', 'c1', 'approved'), (pg_temp.id('OW'), null, 'Sem página', 'c2', 'approved');
alter table public.posts enable trigger enforce_post_moderation_trg;
-- As the Worker calls it for a visitor: the member's own token (SECURITY INVOKER).
select pg_temp.act('ST'); set local role authenticated;
do $$
declare v jsonb := public.get_cached_profile_view(pg_temp.id('OW')); b jsonb := v -> 'businessProfile';
begin
  perform pg_temp.check((v ->> 'postsCount')::int = 2 and jsonb_array_length(v -> 'posts') = 2, 'a post that still carries business_id is the person''s post');
  perform pg_temp.check(pg_temp.keys_of(b) = array['address', 'categories', 'category', 'continent_id', 'country_id', 'email', 'has_menu', 'id', 'is_verified',
                                                   'owner_id', 'phone', 'public_id', 'rating', 'reviews', 'status'],
    'businessProfile carries the 15 contract keys');
  perform pg_temp.check((b ->> 'id')::uuid = pg_temp.id('P') and (b ->> 'owner_id')::uuid = pg_temp.id('OW') and (b ->> 'has_menu')::boolean
                    and (b ->> 'rating')::numeric = 4.5 and (b ->> 'reviews')::int = 2 and b ->> 'status' = 'active',
    'businessProfile is the owner''s active page with its menu, rating and reviews');
  perform pg_temp.check(public.get_cached_profile_view(pg_temp.id('PO')) -> 'businessProfile' = 'null'::jsonb, 'a pending page is not in the shared view');
  perform pg_temp.check(pg_temp.has_keys(v, array['profile', 'posts', 'postsCount', 'reposts', 'journeys', 'businessProfile'])
                    and pg_temp.has_keys(v -> 'profile', array['poster_url', 'poster_background_id', 'destination_country']),
    'the rest of the view is unchanged');
end $$;
reset role;
-- The entry is shared across viewers: a pending menu is no menu even for a viewer whose row security
-- shows it (an administrator), so the answer never depends on who asked.
select pg_temp.act_none();
insert into public.interactive_menus (business_id, status) values (pg_temp.id('PU'), 'pending');
select pg_temp.act('AD'); set local role authenticated;
select pg_temp.check((public.get_cached_profile_view(pg_temp.id('UN')) -> 'businessProfile' ->> 'has_menu')::boolean = false,
  'a pending menu is no menu in the shared view, whoever asks');
reset role;
-- The Hub counts the owner's posts, not the page's.
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.check((public.hub_analytics() ->> 'posts')::int = 2 and (public.hub_analytics() ->> 'followers')::int = 0 and (public.hub_analytics() ->> 'reviews_count')::int = 2,
  'hub_analytics counts posts by author');
reset role;
-- Suggested specialists link to the person.
select pg_temp.check(pg_get_functiondef('public.rec_surface_specialists(integer,integer)'::regprocedure) ~ $q$'ownerId', r.owner_id$q$,
  'rec_surface_specialists carries ownerId in the display');
-- The bodies are, byte for byte, the ones the migrations accept on a second run (their drift guards):
-- what this database holds is what production will hold.
do $$ begin
  perform pg_temp.check(md5(pg_get_functiondef('public.get_cached_profile_view(uuid)'::regprocedure)) = '2d91fd9b438b773d4dcee5254d44e228', 'get_cached_profile_view is the body 20261023100000 wrote');
  perform pg_temp.check(md5(pg_get_functiondef('public.hub_analytics()'::regprocedure)) = 'ee4cddf4ee87b7508ae6a3067b5c8599', 'hub_analytics is the body 20261023100000 wrote');
  perform pg_temp.check(md5(pg_get_functiondef('public.rec_surface_specialists(integer,integer)'::regprocedure)) = '034b3254a089d00fe03fb5944fb84227', 'rec_surface_specialists is the body 20261023100000 wrote');
  perform pg_temp.check(md5(pg_get_functiondef('public.public_sitemap_data()'::regprocedure)) = '9d96a86d40a7f544b63401881d063a94', 'public_sitemap_data is the body 20261023102000 wrote');
end $$;

do $$ begin raise notice 'ALL SPECIALIST PROFILE IDENTITY TESTS PASSED'; end $$;

rollback;
