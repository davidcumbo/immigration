-- platform_delivery_language + African preferred_language storage
-- Runs in BEGIN … ROLLBACK on a disposable database after the migration.

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;

select pg_temp.check(to_regprocedure('public.platform_delivery_language(text)') is not null,
  'platform_delivery_language exists');

select pg_temp.check(public.platform_delivery_language('ln') = 'fr', 'Lingala → French');
select pg_temp.check(public.platform_delivery_language('umb') = 'pt', 'Umbundu → Portuguese');
select pg_temp.check(public.platform_delivery_language('zu') = 'en', 'Zulu → English');
select pg_temp.check(public.platform_delivery_language('sw') = 'sw', 'Kiswahili stays');
select pg_temp.check(public.platform_delivery_language('ln-CD') = 'fr', 'region tag stripped');
select pg_temp.check(public.platform_delivery_language('ibinda') = 'pt', 'Ibinda → Portuguese');
select pg_temp.check(public.platform_delivery_language('ar') = 'fr', 'Arabic → French delivery');

-- Remaining notice writers resolve through the delivery map (no left(..., 2) truncation).
select pg_temp.check(
  to_regprocedure('public.specialist_verification_notify(uuid, text, text)') is null
  or pg_get_functiondef('public.specialist_verification_notify(uuid, text, text)'::regprocedure)
       like '%platform_delivery_language%',
  'specialist_verification_notify uses platform_delivery_language');
select pg_temp.check(
  to_regprocedure('public.mentoring_provider_health_record(boolean, text)') is null
  or pg_get_functiondef('public.mentoring_provider_health_record(boolean, text)'::regprocedure)
       like '%platform_delivery_language%',
  'mentoring_provider_health_record uses platform_delivery_language');

-- preferred_language accepts ids longer than 2 characters
do $$
declare
  v uuid := gen_random_uuid();
begin
  insert into auth.users (id) values (v);
  insert into public.profiles (id, full_name, preferred_language) values (v, 'Locale Wide', 'ibinda');
  perform pg_temp.check(
    (select preferred_language from public.profiles where id = v) = 'ibinda',
    'preferred_language stores ibinda'
  );
  perform pg_temp.check(public.panfilo_account_language(v) = 'pt', 'panfilo_account_language(ibinda) → pt');
end $$;

-- Lingala reader gets French in-app notification text
do $$
declare
  v uuid := gen_random_uuid();
  r record;
begin
  insert into auth.users (id) values (v);
  insert into public.profiles (id, full_name, preferred_language) values (v, 'Lingala Reader', 'ln');
  insert into public.notifications (user_id, type, title, content, status, dedupe_key)
  values (v, 'post_moderation', 'Publicação aprovada',
          'A sua publicação foi aprovada e já está visível no feed.',
          'sent', 'african-lang:' || gen_random_uuid()::text)
  returning title, content into r;
  perform pg_temp.check(r.title = 'Publication approuvée'
    or r.title ilike '%approuv%',
    'ln notification localized via French: ' || coalesce(r.title, 'null'));
end $$;

rollback;
\echo ALL AFRICAN LOCALE DELIVERY LANGUAGE TESTS PASSED
