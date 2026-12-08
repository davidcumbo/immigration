-- HIMMIH — African (and Arabic) UI locales in notifications, e-mails and language resolution.
--
-- Owner (2026-12-08): include the new languages in the existing systems; when a delivery
-- catalogue only has pt/en/fr/es/sw, map each African UI locale onto that country's official
-- language (Lingala → French, Umbundu → Portuguese, …) instead of leaving the row in Portuguese
-- or falling back to English by truncating the id to two letters.
--
-- Also widens profiles.preferred_language past VARCHAR(2) so ids like umb / ibinda / zgh store.
--
-- ROLLBACK sketch (as postgres, one transaction):
--   drop function if exists public.platform_delivery_language(text);
--   -- restore notifications_localize / panfilo_account_language / render_notification_email
--   -- from platform_rollback_20261208140000 if needed

set local lock_timeout = '5s';

create table if not exists public.platform_rollback_20261208140000 (
  signature text primary key,
  definition jsonb not null,
  saved_at timestamptz not null default now()
);
alter table public.platform_rollback_20261208140000 enable row level security;
revoke all on public.platform_rollback_20261208140000 from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. Store full locale ids on the account (umb, ibinda, zgh, …).
-- profiles_private selects preferred_language, so the view must be dropped
-- before the type change and recreated with the same body + owner rights.
-- ---------------------------------------------------------------------------
do $widen$
declare
  v_def text;
  v_comment text;
  v_len int;
  v_trig text;
  v_guard boolean := false;
begin
  if not exists (
    select 1
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'profiles'
       and column_name = 'preferred_language'
  ) then
    return;
  end if;

  select character_maximum_length into v_len
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'profiles'
     and column_name = 'preferred_language';
  if v_len is not null and v_len >= 16 then
    return;
  end if;

  -- View + UPDATE OF trigger both pin the column type; drop, widen, restore.
  -- Production carries guard_profiles_private_owner_rights (fires on ALTER TABLE and
  -- casts profiles_private::regclass); disposable CI may not. Disable only when present.
  select exists (
    select 1 from pg_catalog.pg_event_trigger where evtname = 'guard_profiles_private_owner_rights'
  ) into v_guard;
  if v_guard then
    alter event trigger guard_profiles_private_owner_rights disable;
  end if;

  begin
    if to_regclass('public.profiles_private') is not null then
      v_def := pg_catalog.pg_get_viewdef('public.profiles_private'::regclass, true);
      v_comment := obj_description('public.profiles_private'::regclass);
      drop view public.profiles_private;
    end if;

    select pg_catalog.pg_get_triggerdef(t.oid, true) into v_trig
      from pg_catalog.pg_trigger t
     where t.tgrelid = 'public.profiles'::regclass
       and t.tgname = 'search_sync_profiles'
       and not t.tgisinternal;
    if v_trig is not null then
      drop trigger search_sync_profiles on public.profiles;
    end if;

    execute $sql$
      alter table public.profiles
        alter column preferred_language type varchar(16)
        using left(preferred_language::text, 16)
    $sql$;

    if v_trig is not null then
      execute v_trig;
    end if;

    if v_def is not null then
      -- Owner rights (security_invoker=false) + barrier: required by
      -- guard_profiles_private_owner_rights and the view's own comment.
      execute format(
        'create view public.profiles_private with (security_barrier = true, security_invoker = false) as %s',
        v_def
      );
      revoke all on public.profiles_private from public, anon, authenticated;
      grant select on public.profiles_private to authenticated;
      grant all on public.profiles_private to service_role;
      if v_comment is not null then
        execute format('comment on view public.profiles_private is %L', v_comment);
      end if;
    end if;
  exception when others then
    if v_guard then
      alter event trigger guard_profiles_private_owner_rights enable;
    end if;
    raise;
  end;

  if v_guard then
    alter event trigger guard_profiles_private_owner_rights enable;
  end if;
end
$widen$;

comment on column public.profiles.preferred_language is
  'Account UI language id (languageRegistry): en/pt/fr/es/sw and African/Arabic locales (ln, umb, ar, …). Null until first save.';

-- ---------------------------------------------------------------------------
-- 2. Map any UI / device language onto a delivery catalogue language.
-- ---------------------------------------------------------------------------
create or replace function public.platform_delivery_language(p_lang text)
returns text
language sql
immutable
parallel safe
as $$
  select case lower(split_part(split_part(coalesce(nullif(btrim(p_lang), ''), 'pt'), '-', 1), '_', 1))
    when 'en' then 'en'
    when 'pt' then 'pt'
    when 'fr' then 'fr'
    when 'es' then 'es'
    when 'sw' then 'sw'
    -- Angola / Cabinda — Portuguese is official.
    when 'umb' then 'pt'
    when 'ibinda' then 'pt'
    -- Congo basin / West Africa Francophone — French is official.
    when 'ln' then 'fr'
    when 'kg' then 'fr'
    when 'fon' then 'fr'
    when 'wo' then 'fr'
    when 'ff' then 'fr'
    -- Maghreb / Horn / Arabic UI — French delivery texts exist today.
    when 'zgh' then 'fr'
    when 'ha' then 'fr'
    when 'so' then 'fr'
    when 'ti' then 'fr'
    when 'ar' then 'fr'
    -- Southern / East Africa — English is an official working language.
    when 'zu' then 'en'
    when 'om' then 'en'
    else 'pt'
  end;
$$;

comment on function public.platform_delivery_language(text) is
  'UI locale → notification/e-mail catalogue language (en/pt/fr/es/sw). African locales use that country''s official language.';

revoke all on function public.platform_delivery_language(text) from public, anon, authenticated;
grant execute on function public.platform_delivery_language(text) to service_role, postgres;

-- ---------------------------------------------------------------------------
-- 3. In-app notification trigger: use the full id + delivery map (not left(..., 2)).
-- ---------------------------------------------------------------------------
create or replace function public.notifications_localize()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_lang text;
  v_title text := new.title;
  v_content text := new.content;
  v_title_done boolean := new.title is null;
  v_content_done boolean := new.content is null;
  r record;
begin
  if new.user_id is null or new.type is null then
    return new;
  end if;

  select public.platform_delivery_language(
           coalesce(nullif(btrim(p.preferred_language), ''), nullif(btrim(p.language), ''), 'pt')
         )
    into v_lang
    from public.profiles p
   where p.id = new.user_id;

  -- Portuguese is the source language of every producer template — leave it alone.
  -- Delivery catalogue languages: en/fr/es/sw (and anything else the table grows to hold).
  if v_lang is null or v_lang = 'pt' or v_lang not in ('en', 'fr', 'es', 'sw') then
    return new;
  end if;

  for r in
    select t.field, t.pattern, t.template
      from public.notification_translations t
     where t.type = new.type and t.lang = v_lang
     order by t.field, t.position
  loop
    if r.field = 'title' and not v_title_done and v_title ~ r.pattern then
      v_title := regexp_replace(v_title, r.pattern, r.template);
      v_title_done := true;
    elsif r.field = 'content' and not v_content_done and v_content ~ r.pattern then
      v_content := regexp_replace(v_content, r.pattern, r.template);
      v_content_done := true;
    end if;
  end loop;

  new.title := v_title;
  new.content := v_content;
  return new;
exception when others then
  return new;
end;
$$;

revoke all on function public.notifications_localize() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Panfilo account language: same delivery map (catalogue is pt/en/fr/es/sw).
-- ---------------------------------------------------------------------------
create or replace function public.panfilo_account_language(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.platform_delivery_language(
           coalesce(nullif(btrim(pr.preferred_language), ''), nullif(btrim(pr.language), ''), 'pt')
         )
    from (select 1) as one
    left join public.profiles pr on pr.id = p_user_id;
$$;

revoke all on function public.panfilo_account_language(uuid) from public, anon, authenticated;
grant execute on function public.panfilo_account_language(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 5. E-mail renderer: normalise p_lang before the en/pt/fr/es/sw branches.
-- Production tip may be the thin wrapper → *_core / payment_receipt, or the
-- older monolithic render_notification_email. Patch whichever shape is live.
-- ---------------------------------------------------------------------------
do $email$
declare
  v_sig text := 'public.render_notification_email(text, text, jsonb)';
  v_core text := 'public.render_notification_email_core(text, text, jsonb)';
  v_receipt text := 'public.render_payment_receipt_email(text, jsonb)';
  v_def text;
  v_body text;
  v_old text;
  v_new text;
  v_old_count int;
  v_new_count int;
begin
  if to_regprocedure(v_sig) is null then
    raise exception 'render_notification_email missing';
  end if;

  select p.prosrc into v_body
    from pg_catalog.pg_proc p
   where p.oid = to_regprocedure(v_sig);

  -- Already normalised at the entry.
  if position('platform_delivery_language' in v_body) > 0 then
    null;
  elsif position('render_notification_email_core' in v_body) > 0 then
    -- Thin wrapper (current production): map once, then hand off.
    v_def := pg_catalog.pg_get_functiondef(to_regprocedure(v_sig));
    insert into public.platform_rollback_20261208140000 (signature, definition)
    values (v_sig, to_jsonb(v_def))
    on conflict (signature) do nothing;
    execute $wrap$
      create or replace function public.render_notification_email(p_kind text, p_lang text, p_params jsonb)
      returns table(subject text, body text, cta_text text)
      language plpgsql
      stable
      set search_path to 'pg_catalog', 'public'
      as $fn$
      declare
        v_lang text := public.platform_delivery_language(p_lang);
      begin
        if p_kind = 'payment_receipt' then
          return query select * from public.render_payment_receipt_email(v_lang, p_params);
          return;
        end if;
        return query select * from public.render_notification_email_core(p_kind, v_lang, p_params);
      end;
      $fn$;
    $wrap$;
    revoke all on function public.render_notification_email(text, text, jsonb) from public, anon, authenticated;
    grant execute on function public.render_notification_email(text, text, jsonb) to service_role;
  else
    -- Monolithic body: same Kiswahili / classic CASE patches as before.
    v_old := $o$BEGIN
  -- Kiswahili (20261106180000): the same messages, from render_notification_email_sw.
  IF lower(left(coalesce(p_lang, ''), 2)) = 'sw' THEN
    RETURN QUERY SELECT * FROM public.render_notification_email_sw(p_kind, p_params);
    RETURN;
  END IF;
  v_customer := COALESCE(v_customer, CASE v_lang WHEN 'pt'$o$;
    v_new := $n$BEGIN
  -- Delivery language (20261208140000): African UI locales map onto en/pt/fr/es/sw.
  v_lang := public.platform_delivery_language(p_lang);
  IF v_lang = 'sw' THEN
    RETURN QUERY SELECT * FROM public.render_notification_email_sw(p_kind, p_params);
    RETURN;
  END IF;
  v_customer := COALESCE(v_customer, CASE v_lang WHEN 'pt'$n$;
    v_new_count := (length(v_body) - length(replace(v_body, v_new, ''))) / greatest(length(v_new), 1);
    if v_new_count <> 1 then
      v_old_count := (length(v_body) - length(replace(v_body, v_old, ''))) / greatest(length(v_old), 1);
      if v_old_count <> 1 then
        v_old := $o2$v_lang text := CASE WHEN p_lang IN ('en','pt','fr','es') THEN p_lang ELSE 'en' END;$o2$;
        v_new := $n2$v_lang text := public.platform_delivery_language(p_lang);$n2$;
        v_old_count := (length(v_body) - length(replace(v_body, v_old, ''))) / greatest(length(v_old), 1);
        v_new_count := (length(v_body) - length(replace(v_body, v_new, ''))) / greatest(length(v_new), 1);
        if v_new_count <> 1 and v_old_count <> 1 then
          raise exception 'render_notification_email does not match expected language preamble (old=%, new=%), refusing',
            v_old_count, v_new_count;
        end if;
      end if;
      if v_new_count <> 1 then
        v_def := pg_catalog.pg_get_functiondef(to_regprocedure(v_sig));
        insert into public.platform_rollback_20261208140000 (signature, definition)
        values (v_sig, to_jsonb(v_def))
        on conflict (signature) do nothing;
        execute replace(v_def, v_old, v_new);
      end if;
    end if;
  end if;

  -- Defence in depth: *_core still truncates / CASE-filters if called with a raw UI locale.
  if to_regprocedure(v_core) is not null then
    select p.prosrc into v_body from pg_catalog.pg_proc p where p.oid = to_regprocedure(v_core);
    if position('platform_delivery_language' in v_body) = 0 then
      v_old := $o3$v_lang text := CASE WHEN p_lang IN ('en','pt','fr','es') THEN p_lang ELSE 'en' END;$o3$;
      v_new := $n3$v_lang text := public.platform_delivery_language(p_lang);$n3$;
      v_old_count := (length(v_body) - length(replace(v_body, v_old, ''))) / greatest(length(v_old), 1);
      if v_old_count = 1 then
        v_def := pg_catalog.pg_get_functiondef(to_regprocedure(v_core));
        insert into public.platform_rollback_20261208140000 (signature, definition)
        values (v_core, to_jsonb(v_def))
        on conflict (signature) do nothing;
        v_def := replace(v_def, v_old, v_new);
        v_old := $o4$IF lower(left(coalesce(p_lang, ''), 2)) = 'sw' THEN
    RETURN QUERY SELECT * FROM public.render_notification_email_sw(p_kind, p_params);
    RETURN;
  END IF;$o4$;
        v_new := $n4$IF v_lang = 'sw' THEN
    RETURN QUERY SELECT * FROM public.render_notification_email_sw(p_kind, p_params);
    RETURN;
  END IF;$n4$;
        if (length(v_body) - length(replace(v_body, $o4$IF lower(left(coalesce(p_lang, ''), 2)) = 'sw' THEN
    RETURN QUERY SELECT * FROM public.render_notification_email_sw(p_kind, p_params);
    RETURN;
  END IF;$o4$, ''))) / greatest(length($o4$IF lower(left(coalesce(p_lang, ''), 2)) = 'sw' THEN
    RETURN QUERY SELECT * FROM public.render_notification_email_sw(p_kind, p_params);
    RETURN;
  END IF;$o4$), 1) = 1 then
          v_def := replace(v_def, v_old, v_new);
        end if;
        execute v_def;
      end if;
    end if;
  end if;

  if to_regprocedure(v_receipt) is not null then
    select p.prosrc into v_body from pg_catalog.pg_proc p where p.oid = to_regprocedure(v_receipt);
    if position('platform_delivery_language' in v_body) = 0 then
      v_old := $o5$v_lang text := case
    when lower(left(coalesce(p_lang, ''), 2)) in ('en', 'pt', 'fr', 'es', 'sw')
      then lower(left(p_lang, 2))
    else 'en'
  end;$o5$;
      v_new := $n5$v_lang text := public.platform_delivery_language(p_lang);$n5$;
      v_old_count := (length(v_body) - length(replace(v_body, v_old, ''))) / greatest(length(v_old), 1);
      if v_old_count = 1 then
        v_def := pg_catalog.pg_get_functiondef(to_regprocedure(v_receipt));
        insert into public.platform_rollback_20261208140000 (signature, definition)
        values (v_receipt, to_jsonb(v_def))
        on conflict (signature) do nothing;
        execute replace(v_def, v_old, v_new);
      end if;
    end if;
  end if;
end
$email$;

-- ---------------------------------------------------------------------------
-- 6. Booking notice writer: resolve language via platform_delivery_language.
-- ---------------------------------------------------------------------------
do $booking$
declare
  v_def text;
  v_body text;
  v_sig text := 'public.booking_notifications_write(uuid[], text[])';
  v_old text := $o$cross join lateral (
      select lower(left(coalesce(nullif(btrim(pr.preferred_language), ''), nullif(btrim(pr.language), ''), 'pt'), 2)) as code
    ) lc
    cross join lateral (
      select case when lc.code in ('en', 'pt', 'fr', 'es', 'sw') then lc.code else 'pt' end as lang
    ) l$o$;
  v_new text := $n$cross join lateral (
      select public.platform_delivery_language(
               coalesce(nullif(btrim(pr.preferred_language), ''), nullif(btrim(pr.language), ''), 'pt')
             ) as lang
    ) l$n$;
  v_old_count int;
  v_new_count int;
begin
  if to_regprocedure(v_sig) is null then
    return;
  end if;
  select p.prosrc into v_body from pg_catalog.pg_proc p where p.oid = to_regprocedure(v_sig);
  v_new_count := (length(v_body) - length(replace(v_body, v_new, ''))) / greatest(length(v_new), 1);
  if v_new_count = 1 then
    return;
  end if;
  v_old_count := (length(v_body) - length(replace(v_body, v_old, ''))) / greatest(length(v_old), 1);
  if v_old_count <> 1 then
    -- Pre-swahili list (no 'sw' in the case).
    v_old := $o2$cross join lateral (
      select lower(left(coalesce(nullif(btrim(pr.preferred_language), ''), nullif(btrim(pr.language), ''), 'pt'), 2)) as code
    ) lc
    cross join lateral (
      select case when lc.code in ('en', 'pt', 'fr', 'es') then lc.code else 'pt' end as lang
    ) l$o2$;
    v_old_count := (length(v_body) - length(replace(v_body, v_old, ''))) / greatest(length(v_old), 1);
  end if;
  if v_old_count <> 1 then
    raise exception 'booking_notifications_write language lateral not found exactly once (found %), refusing', v_old_count;
  end if;
  v_def := pg_catalog.pg_get_functiondef(to_regprocedure(v_sig));
  insert into public.platform_rollback_20261208140000 (signature, definition)
  values (v_sig, to_jsonb(v_def))
  on conflict (signature) do nothing;
  execute replace(v_def, v_old, v_new);
end
$booking$;

-- ---------------------------------------------------------------------------
-- 7. HIMMIH Business bootstrap: African account languages map onto offered ones.
-- ---------------------------------------------------------------------------
do $biz$
declare
  v_sig text := 'public.business_bootstrap()';
  v_def text;
  v_body text;
  v_old text := $o$p.preferred_language in ('en', 'pt', 'es', 'fr', 'sw') then p.preferred_language$o$;
  v_new text := $n$nullif(btrim(p.preferred_language), '') is not null
          then public.platform_delivery_language(p.preferred_language)$n$;
  v_old_count int;
  v_new_count int;
begin
  if to_regprocedure(v_sig) is null then
    return;
  end if;
  select p.prosrc into v_body from pg_catalog.pg_proc p where p.oid = to_regprocedure(v_sig);
  v_new_count := (length(v_body) - length(replace(v_body, v_new, ''))) / greatest(length(v_new), 1);
  if v_new_count = 1 then
    return;
  end if;
  v_old_count := (length(v_body) - length(replace(v_body, v_old, ''))) / greatest(length(v_old), 1);
  if v_old_count <> 1 then
    raise exception 'business_bootstrap preferred_language filter not found exactly once (found %), refusing', v_old_count;
  end if;
  v_def := pg_catalog.pg_get_functiondef(to_regprocedure(v_sig));
  insert into public.platform_rollback_20261208140000 (signature, definition)
  values (v_sig, to_jsonb(v_def))
  on conflict (signature) do nothing;
  execute replace(v_def, v_old, v_new);
end
$biz$;

-- ---------------------------------------------------------------------------
-- 8. Panfilo notice writer: same delivery map (was left(..., 2) + four-language case).
-- ---------------------------------------------------------------------------
do $panfilo$
declare
  v_sig text := 'public.panfilo_notifications_write(text[], uuid[], uuid[])';
  v_def text;
  v_body text;
  v_old text := $o$cross join lateral (
        select lower(left(coalesce(nullif(btrim(pr.preferred_language), ''), nullif(btrim(pr.language), ''), 'pt'), 2)) as code
      ) lc
      cross join lateral (
        select case when lc.code in ('en', 'pt', 'fr', 'es') then lc.code else 'pt' end as lang
      ) l$o$;
  v_new text := $n$cross join lateral (
        select public.platform_delivery_language(
                 coalesce(nullif(btrim(pr.preferred_language), ''), nullif(btrim(pr.language), ''), 'pt')
               ) as lang
      ) l$n$;
  v_old_count int;
  v_new_count int;
begin
  if to_regprocedure(v_sig) is null then
    return;
  end if;
  select p.prosrc into v_body from pg_catalog.pg_proc p where p.oid = to_regprocedure(v_sig);
  v_new_count := (length(v_body) - length(replace(v_body, v_new, ''))) / greatest(length(v_new), 1);
  if v_new_count = 1 then
    return;
  end if;
  v_old_count := (length(v_body) - length(replace(v_body, v_old, ''))) / greatest(length(v_old), 1);
  if v_old_count <> 1 then
    -- If Kiswahili was folded into the case later.
    v_old := $o2$cross join lateral (
        select lower(left(coalesce(nullif(btrim(pr.preferred_language), ''), nullif(btrim(pr.language), ''), 'pt'), 2)) as code
      ) lc
      cross join lateral (
        select case when lc.code in ('en', 'pt', 'fr', 'es', 'sw') then lc.code else 'pt' end as lang
      ) l$o2$;
    v_old_count := (length(v_body) - length(replace(v_body, v_old, ''))) / greatest(length(v_old), 1);
  end if;
  if v_old_count <> 1 then
    raise exception 'panfilo_notifications_write language lateral not found exactly once (found %), refusing', v_old_count;
  end if;
  v_def := pg_catalog.pg_get_functiondef(to_regprocedure(v_sig));
  insert into public.platform_rollback_20261208140000 (signature, definition)
  values (v_sig, to_jsonb(v_def))
  on conflict (signature) do nothing;
  execute replace(v_def, v_old, v_new);
end
$panfilo$;

-- ---------------------------------------------------------------------------
-- 9. Specialist verification notices: stop truncating to 2 letters (umb/ibinda/…).
-- ---------------------------------------------------------------------------
do $spec$
declare
  v_sig text := 'public.specialist_verification_notify(uuid, text, text)';
  v_def text;
  v_body text;
  v_old text := $o$select b.owner_id, lower(left(coalesce(p.preferred_language, 'pt'), 2))
    into v_owner, v_lang
    from public.business_profiles b
    left join public.profiles p on p.id = b.owner_id
   where b.id = p_business_id;
  if v_owner is null then
    return;
  end if;
  if v_lang not in ('pt', 'en', 'es', 'fr') then
    v_lang := 'pt';
  end if;$o$;
  v_new text := $n$select b.owner_id,
         public.platform_delivery_language(coalesce(p.preferred_language, 'pt'))
    into v_owner, v_lang
    from public.business_profiles b
    left join public.profiles p on p.id = b.owner_id
   where b.id = p_business_id;
  if v_owner is null then
    return;
  end if;
  -- This writer only ships pt/en/es/fr copy (no Kiswahili templates).
  if v_lang not in ('pt', 'en', 'es', 'fr') then
    v_lang := 'pt';
  end if;$n$;
  v_old_count int;
  v_new_count int;
begin
  if to_regprocedure(v_sig) is null then
    return;
  end if;
  select p.prosrc into v_body from pg_catalog.pg_proc p where p.oid = to_regprocedure(v_sig);
  v_new_count := (length(v_body) - length(replace(v_body, v_new, ''))) / greatest(length(v_new), 1);
  if v_new_count = 1 then
    return;
  end if;
  v_old_count := (length(v_body) - length(replace(v_body, v_old, ''))) / greatest(length(v_old), 1);
  if v_old_count <> 1 then
    raise exception 'specialist_verification_notify language resolve not found exactly once (found %), refusing', v_old_count;
  end if;
  v_def := pg_catalog.pg_get_functiondef(to_regprocedure(v_sig));
  insert into public.platform_rollback_20261208140000 (signature, definition)
  values (v_sig, to_jsonb(v_def))
  on conflict (signature) do nothing;
  execute replace(v_def, v_old, v_new);
end
$spec$;

-- ---------------------------------------------------------------------------
-- 10. Mentoring provider health notices: same delivery map (admin recipients).
-- ---------------------------------------------------------------------------
do $mentor$
declare
  v_sig text := 'public.mentoring_provider_health_record(boolean, text)';
  v_def text;
  v_body text;
  v_old text := $o$select case lower(left(coalesce(p.preferred_language, 'pt'), 2))
                 when 'en' then 'en' when 'es' then 'es' when 'fr' then 'fr' else 'pt'
               end as lang$o$;
  v_new text := $n$select case public.platform_delivery_language(coalesce(p.preferred_language, 'pt'))
                 when 'en' then 'en' when 'es' then 'es' when 'fr' then 'fr' else 'pt'
               end as lang$n$;
  v_old_count int;
  v_new_count int;
begin
  if to_regprocedure(v_sig) is null then
    return;
  end if;
  select p.prosrc into v_body from pg_catalog.pg_proc p where p.oid = to_regprocedure(v_sig);
  v_new_count := (length(v_body) - length(replace(v_body, v_new, ''))) / greatest(length(v_new), 1);
  if v_new_count = 1 then
    return;
  end if;
  v_old_count := (length(v_body) - length(replace(v_body, v_old, ''))) / greatest(length(v_old), 1);
  if v_old_count <> 1 then
    raise exception 'mentoring_provider_health_record language case not found exactly once (found %), refusing', v_old_count;
  end if;
  v_def := pg_catalog.pg_get_functiondef(to_regprocedure(v_sig));
  insert into public.platform_rollback_20261208140000 (signature, definition)
  values (v_sig, to_jsonb(v_def))
  on conflict (signature) do nothing;
  execute replace(v_def, v_old, v_new);
end
$mentor$;

NOTIFY pgrst, 'reload schema';
