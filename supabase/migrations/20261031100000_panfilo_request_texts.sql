-- Modo PANFILO.ai: the specialist reads the request in the language of their own account. The owner,
-- 2026-10-31: Â«o especialista deve receber a proposta na lÃ­ngua da sua conta, incluindo a descriÃ§Ã£o do
-- Panfilo, porque assim o especialista pode nÃ£o entenderÂ» and Â«se quem envia a proposta Ã© o Panfilo,
-- entÃ£o o Panfilo consegue notar que a conta do especialista Ã© de lÃ­ngua X e enviar naquela lÃ­nguaÂ».
--   1. panfilo_account_language(user): an account's language as every Panfilo notice already reads it
--      (preferred_language, else language; two letters; pt, en, fr or es, else pt).
--   2. panfilo_request_texts: a request's title and brief in another language, written by Panfilo.ai for
--      the member who sent it. Written once; gone with the request (cascade) and with its text (the
--      redaction that empties title and brief deletes them). RLS on, no policy, no grant.
--   3. panfilo_recipient_languages(business_ids, case_type): the languages of the accounts the member may
--      send this case to â€” languages only, never whose; an ineligible page is simply absent.
--   4. panfilo_request_texts_add(request, texts): the member's own open request, within 15 minutes of
--      being sent, one text per language its specialists read that is not the request's own, under the
--      original's checks (panfilo_text_ok, never the member's name).
--   5. panfilo_inbox_item: the text in the reader's account language when there is one, with the
--      original and its language beside it. panfilo_requests_export_mine: the member's export carries the
--      translations too. Both are 20261030100000's bodies with only those edits; guarded, and the replaced
--      definitions are saved for the rollback.
--
-- BEFORE APPLYING: md5(pg_get_functiondef(...)) of the live definitions this file replaces (20261030100000's):
--   panfilo_inbox_item(uuid, boolean)       fbb5406ee64feb257f39aa553b83392a
--   panfilo_requests_export_mine()          f20c9d913330fb2dc25f6fce3f66a211
--
-- ROLLBACK (as postgres, in one transaction):
--   do $$ declare d jsonb; begin for d in select definition from public.panfilo_rollback_20261031100000 loop execute d #>> '{}'; end loop; end $$;
--   drop function if exists public.panfilo_request_texts_add(uuid, jsonb);
--   drop function if exists public.panfilo_recipient_languages(uuid[], text);
--   drop trigger if exists panfilo_request_texts_redact on public.panfilo_requests;
--   drop table if exists public.panfilo_request_texts;
--   drop function if exists public.panfilo_request_texts_redact();
--   drop function if exists public.panfilo_request_texts_frozen();
--   drop function if exists public.panfilo_account_language(uuid);
--   drop table if exists public.panfilo_rollback_20261031100000;
--   delete from supabase_migrations.schema_migrations where version = '20261031100000';

set local lock_timeout = '5s';

do $guard$
declare
  v_fn record;
begin
  for v_fn in
    select f.signature, f.accepted, md5(pg_get_functiondef(to_regprocedure(f.signature))) as found
      from (values
        -- the definition this was written against, then the one this file writes
        ('public.panfilo_inbox_item(uuid, boolean)', array['fbb5406ee64feb257f39aa553b83392a', '761d0d3ae168ea4c4311305e48e53ac1']),
        ('public.panfilo_requests_export_mine()', array['f20c9d913330fb2dc25f6fce3f66a211', '0ce50ddfd28f2a466b334d4e7b22a34d'])
      ) as f(signature, accepted)
  loop
    if v_fn.found is null or not (v_fn.found = any (v_fn.accepted)) then
      raise exception '% is not the definition 20261031100000 was written against (md5 %), refusing to replace it',
        v_fn.signature, v_fn.found;
    end if;
  end loop;
end
$guard$;

-- What this file replaces, for the rollback above: read by postgres only.
create table if not exists public.panfilo_rollback_20261031100000 (
  signature text primary key,
  definition jsonb not null,
  saved_at timestamptz not null default now()
);
alter table public.panfilo_rollback_20261031100000 enable row level security;
revoke all on public.panfilo_rollback_20261031100000 from public, anon, authenticated, service_role;
insert into public.panfilo_rollback_20261031100000 (signature, definition)
select f.sig, to_jsonb(pg_get_functiondef(to_regprocedure(f.sig)))
  from (values ('public.panfilo_inbox_item(uuid, boolean)'), ('public.panfilo_requests_export_mine()')) as f(sig)
on conflict (signature) do nothing;

-- â”€â”€ 1. An account's language â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- As panfilo_notifications_write reads it for every notice: the profile's preferred language, else its
-- language, two letters, one the platform speaks â€” else Portuguese.
create or replace function public.panfilo_account_language(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case when l.code in ('en', 'pt', 'fr', 'es') then l.code else 'pt' end
    from (select lower(left(coalesce(nullif(btrim(pr.preferred_language), ''), nullif(btrim(pr.language), ''), 'pt'), 2)) as code
            from (select 1) as one
            left join public.profiles pr on pr.id = p_user_id) l;
$$;
revoke all on function public.panfilo_account_language(uuid) from public, anon, authenticated;
grant execute on function public.panfilo_account_language(uuid) to service_role;

-- â”€â”€ 2. The translations â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
create table if not exists public.panfilo_request_texts (
  request_id uuid not null references public.panfilo_requests (id) on delete cascade,
  language text not null check (language in ('pt', 'en', 'fr', 'es')),
  title text not null check (char_length(title) between 3 and 120),
  brief text not null check (char_length(brief) between 20 and 1600),
  created_at timestamptz not null default now(),
  primary key (request_id, language)
);
alter table public.panfilo_request_texts enable row level security;
revoke all on public.panfilo_request_texts from public, anon, authenticated;

-- Written once: a translation says what the member approved, in another language, and nothing else later.
create or replace function public.panfilo_request_texts_frozen()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.booking_refuse(409, 'panfilo_state_invalid', 'A translation is written once.');
  return null;
end;
$$;
revoke all on function public.panfilo_request_texts_frozen() from public, anon, authenticated;
grant execute on function public.panfilo_request_texts_frozen() to service_role;
drop trigger if exists panfilo_request_texts_frozen on public.panfilo_request_texts;
create trigger panfilo_request_texts_frozen
  before update on public.panfilo_request_texts
  for each row execute function public.panfilo_request_texts_frozen();

-- The text goes (30 days after closing, or when the member erases it): its translations go with it.
create or replace function public.panfilo_request_texts_redact()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  delete from public.panfilo_request_texts t where t.request_id = new.id;
  return null;
end;
$$;
revoke all on function public.panfilo_request_texts_redact() from public, anon, authenticated;
grant execute on function public.panfilo_request_texts_redact() to service_role;
drop trigger if exists panfilo_request_texts_redact on public.panfilo_requests;
create trigger panfilo_request_texts_redact
  after update of title, brief on public.panfilo_requests
  for each row when (new.title is null and new.brief is null)
  execute function public.panfilo_request_texts_redact();

-- â”€â”€ 3. The languages a request will be read in â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- For the pages the caller may send this kind of case to, the languages of their owners' accounts â€”
-- distinct, sorted, never whose. The Worker translates into them before it sends the request.
create or replace function public.panfilo_recipient_languages(p_business_ids uuid[], p_case_type text)
returns text[]
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to ask specialists.');
  end if;
  if p_business_ids is null or cardinality(p_business_ids) not between 1 and 3 then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Ask about 1 to 3 specialists.', 'business_ids');
  end if;
  if p_case_type is null or p_case_type not in ('no_listed_service', 'document_review', 'legal_review') then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Name the kind of case.', 'case_type');
  end if;
  return coalesce((
    select array_agg(distinct public.panfilo_account_language(bp.owner_id) order by public.panfilo_account_language(bp.owner_id))
      from public.business_profiles bp
     where bp.id = any (p_business_ids)
       and public.panfilo_specialist_eligible(bp.id, v_uid, p_case_type) is true), '{}'::text[]);
end;
$$;
revoke all on function public.panfilo_recipient_languages(uuid[], text) from public, anon, authenticated;
grant execute on function public.panfilo_recipient_languages(uuid[], text) to authenticated, service_role;

-- â”€â”€ 4. Writing them â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- The member's own open request, within 15 minutes of being sent (the Worker writes them at once): one
-- text per language its specialists read, other than the request's own, under the original's checks.
-- A language already written stays as it is. Returns how many were written.
create or replace function public.panfilo_request_texts_add(p_request_id uuid, p_texts jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_status text;
  v_language text;
  v_created timestamptz;
  v_wanted text[];
  v_name text;
  v_item jsonb;
  v_text_language text;
  v_title text;
  v_brief text;
  v_rows integer;
  v_added integer := 0;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to send requests.');
  end if;
  if p_texts is null or jsonb_typeof(p_texts) <> 'array' or jsonb_array_length(p_texts) not between 1 and 3 then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Send 1 to 3 texts.', 'texts');
  end if;
  select r.status, r.language, r.created_at into v_status, v_language, v_created
    from public.panfilo_requests r where r.id = p_request_id and r.member_id = v_uid for update;
  if v_status is null then
    perform public.booking_refuse(404, 'panfilo_request_unavailable', 'No such request.');
  end if;
  if v_status <> 'open' or v_created < now() - interval '15 minutes' then
    perform public.booking_refuse(409, 'panfilo_request_closed', 'This request takes no more texts.');
  end if;
  select array_agg(distinct public.panfilo_account_language(bp.owner_id)) into v_wanted
    from public.panfilo_request_recipients r
    join public.business_profiles bp on bp.id = r.business_id
   where r.request_id = p_request_id;
  select nullif(btrim(p.full_name), '') into v_name from public.profiles p where p.id = v_uid;

  for v_item in select e.value from jsonb_array_elements(p_texts) as e(value) loop
    v_text_language := case when jsonb_typeof(v_item -> 'language') = 'string' then v_item ->> 'language' end;
    v_title := case when jsonb_typeof(v_item -> 'title') = 'string' then btrim(v_item ->> 'title') end;
    v_brief := case when jsonb_typeof(v_item -> 'brief') = 'string' then btrim(v_item ->> 'brief') end;
    if v_text_language is null or v_text_language = v_language or not (v_text_language = any (coalesce(v_wanted, '{}'::text[]))) then
      perform public.booking_refuse(422, 'panfilo_request_invalid', 'No specialist of this request reads that language.', 'language');
    end if;
    if public.panfilo_text_ok(v_title, 3, 120) is not true then
      perform public.booking_refuse(422, 'panfilo_text_contact', 'The title has a link, a contact or an invalid character.', 'title');
    end if;
    if public.panfilo_text_ok(v_brief, 20, 1600) is not true then
      perform public.booking_refuse(422, 'panfilo_text_contact', 'The brief has a link, a contact or an invalid character.', 'brief');
    end if;
    if char_length(coalesce(v_name, '')) >= 3
       and (v_title || E'\n' || v_brief) ~* ('\m' || regexp_replace(v_name, '([^[:alnum:][:space:]])', '\\\1', 'g') || '\M') then
      perform public.booking_refuse(422, 'panfilo_text_contact', 'The text names you: the specialist sees your name only when you accept a proposal.', 'brief');
    end if;
    insert into public.panfilo_request_texts (request_id, language, title, brief)
    values (p_request_id, v_text_language, v_title, v_brief)
    on conflict (request_id, language) do nothing;
    get diagnostics v_rows = row_count;
    v_added := v_added + v_rows;
  end loop;
  return v_added;
end;
$$;
revoke all on function public.panfilo_request_texts_add(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.panfilo_request_texts_add(uuid, jsonb) to authenticated, service_role;

-- â”€â”€ 5. Reading them â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- 20261030100000's inbox item, plus: the title and the brief in the reader's account language when
-- Panfilo.ai wrote them in it ("translated_from" is then the language the member wrote in, and the
-- original sits beside it as title_original / brief_original) â€” under the same rule as the original:
-- only while the specialist may still act on the request, or holds the booking it became.
create or replace function public.panfilo_inbox_item(p_recipient_id uuid, p_with_brief boolean)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
           'recipient_id', r.id, 'request_ref', req.ref, 'status', r.status,
           'case_type', req.case_type, 'help_kind', req.help_kind, 'country_code', req.country_code, 'language', req.language,
           'mode_wanted', req.mode_wanted, 'time_window', req.time_window, 'comparison', req.strategy = 'compare', 'sensitive', req.sensitive,
           'title', case when w.member_text then coalesce(tx.title, req.title) end,
           'translated_from', case when w.member_text and tx.title is not null then req.language end,
           'title_original', case when w.member_text and tx.title is not null then req.title end,
           'created_at', r.created_at, 'answer_due_at', r.answer_due_at,
           'seen_at', r.seen_at, 'answered_at', r.answered_at, 'closed_at', r.closed_at,
           'adj', case when r.adj_requested_at is not null then jsonb_build_object(
                    'target_price', r.adj_target_price, 'target_minutes', r.adj_target_minutes, 'other_times', r.adj_other_times,
                    'requested_at', r.adj_requested_at, 'answer', r.adj_answer) end,
           'quote', (select jsonb_build_object(
                       'id', q.id, 'version', q.version, 'status', q.status, 'price', q.price, 'currency', q.currency,
                       'price_includes_taxes', q.price_includes_taxes, 'duration_minutes', q.duration_minutes, 'mode', q.mode,
                       'proposed_times', to_jsonb(q.proposed_times), 'time_zone', q.time_zone, 'panfilo_may_book', q.panfilo_may_book,
                       'validity_hours', q.validity_hours, 'valid_until', q.valid_until,
                       'turnaround_value', q.turnaround_value, 'turnaround_unit', q.turnaround_unit, 'note', q.note)
                       from public.panfilo_quotes q where q.recipient_id = r.id order by q.version desc limit 1))
         || case when p_with_brief then jsonb_build_object(
                  'brief', case when w.member_text then coalesce(tx.brief, req.brief) end,
                  'brief_original', case when w.member_text and tx.brief is not null then req.brief end)
                 else '{}'::jsonb end
    from public.panfilo_request_recipients r
    join public.panfilo_requests req on req.id = r.request_id
    left join public.business_profiles bp on bp.id = r.business_id
    left join public.panfilo_request_texts tx
      on tx.request_id = req.id and tx.language = public.panfilo_account_language(bp.owner_id) and req.title is not null
    cross join lateral (
      select r.status in ('sent', 'seen', 'quoted', 'adjustment_requested', 'accepted') as member_text
    ) w
   where r.id = p_recipient_id;
$$;
revoke all on function public.panfilo_inbox_item(uuid, boolean) from public, anon, authenticated;
grant execute on function public.panfilo_inbox_item(uuid, boolean) to service_role;

-- 20261030100000's export, plus the translations Panfilo.ai wrote of the member's own requests.
create or replace function public.panfilo_requests_export_mine()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to export your requests.');
  end if;
  -- The member's own actions and what the system did to the request as a whole (expired). What the
  -- system did to one specialist's part of it stays out: it would say why that specialist left.
  return jsonb_build_object(
    'requests', public.panfilo_requests_of(v_uid, null, null, false),
    'translations', coalesce((
      select jsonb_agg(jsonb_build_object('request_ref', req.ref, 'language', t.language, 'title', t.title, 'brief', t.brief, 'created_at', t.created_at)
                       order by req.ref, t.language)
        from public.panfilo_request_texts t
        join public.panfilo_requests req on req.id = t.request_id
       where req.member_id = v_uid), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('request_ref', req.ref, 'event', e.event, 'actor_kind', e.actor_kind, 'facts', e.facts, 'created_at', e.created_at)
                       order by e.id)
        from public.panfilo_case_events e
        join public.panfilo_requests req on req.id = e.request_id
       where req.member_id = v_uid and (e.actor_id = v_uid or (e.actor_kind = 'system' and e.recipient_id is null))), '[]'::jsonb));
end;
$$;
revoke all on function public.panfilo_requests_export_mine() from public, anon, authenticated;
grant execute on function public.panfilo_requests_export_mine() to authenticated, service_role;

-- â”€â”€ 6. What this migration promises, checked where it ran â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
do $check$
declare
  v_bad text;
begin
  select string_agg(t.name, ', ') into v_bad
    from unnest(array['panfilo_request_texts', 'panfilo_rollback_20261031100000']) as t(name)
    left join pg_class c on c.oid = to_regclass('public.' || t.name)
   where c.oid is null
      or not c.relrowsecurity
      or exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t.name)
      or has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger')
      or has_table_privilege('authenticated', c.oid, 'select, insert, update, delete, truncate, references, trigger');
  if v_bad is not null then
    raise exception 'Modo Panfilo.ai tables are open to clients: %', v_bad;
  end if;

  select string_agg(f.sig, ', ') into v_bad
    from (values
      ('public.panfilo_recipient_languages(uuid[], text)', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_request_texts_add(uuid, jsonb)', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_requests_export_mine()', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_inbox_item(uuid, boolean)', array['postgres', 'service_role']),
      ('public.panfilo_account_language(uuid)', array['postgres', 'service_role']),
      ('public.panfilo_request_texts_frozen()', array['postgres', 'service_role']),
      ('public.panfilo_request_texts_redact()', array['postgres', 'service_role'])
    ) as f(sig, callers)
    left join pg_proc p on p.oid = to_regprocedure(f.sig)
   where p.oid is null
      or not p.prosecdef
      or not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search_path=pg_catalog%')
      or (select array_agg(distinct coalesce(r.rolname::text, 'public') order by coalesce(r.rolname::text, 'public'))
            from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
            left join pg_roles r on r.oid = a.grantee
           where a.privilege_type = 'EXECUTE') is distinct from f.callers;
  if v_bad is not null then
    raise exception 'Modo Panfilo.ai functions with the wrong security or callers: %', v_bad;
  end if;
end
$check$;

notify pgrst, 'reload schema';
