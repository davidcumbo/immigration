-- Remove Tigrinya (ti) as a product UI locale (2026-12-08).
--
-- The member dictionaries and language registry no longer ship `ti`. Accounts that
-- still have preferred_language / language = ti (or ti-ER / ti-ET) would otherwise
-- keep a dead preference. Clear those columns so the next session falls back to the
-- device default via resolveAccountPreferences / resolveInitialLanguage.
--
-- Also drop the `when 'ti'` arm from platform_delivery_language so the delivery map
-- matches the registry. Historical migration files that introduced the arm are left
-- untouched (applied history is immutable).

-- 1. Clear stored Tigrinya preferences ----------------------------------------------

update public.profiles
   set preferred_language = null
 where lower(btrim(coalesce(preferred_language, ''))) in ('ti', 'ti-er', 'ti-et');

update public.profiles
   set language = null
 where lower(btrim(coalesce(language, ''))) in ('ti', 'ti-er', 'ti-et');

-- 2. Delivery map without Tigrinya --------------------------------------------------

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
    when 'ar' then 'fr'
    -- Southern / East Africa / Ethiopia — English is an official working language
    -- (Amharic UI; catalogue/geo surfaces that only exist in en/pt/fr/es/sw use English).
    when 'zu' then 'en'
    when 'om' then 'en'
    when 'am' then 'en'
    else 'pt'
  end;
$$;

comment on function public.platform_delivery_language(text) is
  'UI locale → notification/e-mail catalogue language (en/pt/fr/es/sw). African locales use that country''s official language.';

revoke all on function public.platform_delivery_language(text) from public, anon, authenticated;
grant execute on function public.platform_delivery_language(text) to service_role, postgres;

-- 3. Self-check ---------------------------------------------------------------------

do $migration$
declare
  v_left integer;
  v_body text;
begin
  select count(*)::integer into v_left
    from public.profiles
   where lower(btrim(coalesce(preferred_language, ''))) in ('ti', 'ti-er', 'ti-et')
      or lower(btrim(coalesce(language, ''))) in ('ti', 'ti-er', 'ti-et');
  if v_left <> 0 then
    raise exception 'remove_tigrinya_locale: % profiles still hold ti language prefs', v_left;
  end if;

  v_body := pg_get_functiondef('public.platform_delivery_language(text)'::regprocedure);
  if position('when ''ti'' then' in v_body) > 0 then
    raise exception 'remove_tigrinya_locale: platform_delivery_language still maps ti';
  end if;
end $migration$;
