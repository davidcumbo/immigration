-- The seller the owner types in Admin → Geral. One row. Empty columns stay null, and the
-- Terms keep the generic governing-law sentence until governing_law is filled.
-- Clients have no table grant. The public page reads legal_seller_public(); an admin writes
-- legal_seller_save(), which checks is_admin() again.
--
-- ROLLBACK: drop function public.legal_seller_save(text, text, text, text);
-- drop function public.legal_seller_public(); drop table public.legal_seller;

set local lock_timeout = '5s';

create table public.legal_seller (
  id smallint primary key default 1 check (id = 1),
  company_name text,
  registered_office text,
  registration_number text,
  governing_law text,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

comment on table public.legal_seller is
  'The one seller named on the Terms and Privacy pages. Null columns are unpublished.';

alter table public.legal_seller enable row level security;
revoke all on table public.legal_seller from public, anon, authenticated;

insert into public.legal_seller (id) values (1);

create or replace function public.legal_seller_public()
returns table (
  company_name text,
  registered_office text,
  registration_number text,
  governing_law text
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select company_name, registered_office, registration_number, governing_law
  from public.legal_seller
  where id = 1;
$$;

revoke all on function public.legal_seller_public() from public;
grant execute on function public.legal_seller_public() to anon, authenticated;

create or replace function public.legal_seller_save(
  p_company_name text,
  p_registered_office text,
  p_registration_number text,
  p_governing_law text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_company text := nullif(btrim(p_company_name), '');
  v_office text := nullif(btrim(p_registered_office), '');
  v_number text := nullif(btrim(p_registration_number), '');
  v_law text := nullif(btrim(p_governing_law), '');
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if char_length(v_company) > 200 or char_length(v_office) > 200
     or char_length(v_number) > 200 or char_length(v_law) > 200 then
    raise exception 'seller field too long' using errcode = '22023';
  end if;
  if v_company ~ '[<>]' or v_office ~ '[<>]' or v_number ~ '[<>]' or v_law ~ '[<>]' then
    raise exception 'seller field rejected' using errcode = '22023';
  end if;
  update public.legal_seller
     set company_name = v_company,
         registered_office = v_office,
         registration_number = v_number,
         governing_law = v_law,
         updated_at = now(),
         updated_by = auth.uid()
   where id = 1;
end;
$$;

revoke all on function public.legal_seller_save(text, text, text, text) from public;
grant execute on function public.legal_seller_save(text, text, text, text) to authenticated;
