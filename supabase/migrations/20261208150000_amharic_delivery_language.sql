-- Amharic (am) UI → English delivery catalogue (notifications / e-mail / legal).
-- Extends platform_delivery_language; does not widen preferred_language again (already varchar(16)).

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
