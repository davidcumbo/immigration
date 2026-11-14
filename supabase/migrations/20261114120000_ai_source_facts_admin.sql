-- Staff (ai_can_manage) list and edit the weekly scraper tables (ai_source_facts).
-- Conversation still never writes this table. Apify / cron remain the automated writers.

create or replace function public.ai_source_facts_admin_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null or not public.ai_can_manage() then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'source_key', f.source_key,
        'scope', f.scope,
        'body', f.body,
        'fetched_at', f.fetched_at
      )
      order by f.source_key, f.scope
    )
    from public.ai_source_facts f
  ), '[]'::jsonb);
end;
$$;

create or replace function public.ai_source_facts_admin_upsert(
  p_source text,
  p_scope text,
  p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_source text;
  v_scope text;
  v_body text;
  v_row public.ai_source_facts%rowtype;
begin
  if auth.uid() is null or not public.ai_can_manage() then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;

  v_source := btrim(coalesce(p_source, ''));
  if v_source not in (
    'travel_advisories', 'eurostat', 'us_courts', 'uscis', 'official_page',
    'fcdo_advice', 'itamaraty_advice', 'africa_visa_portals', 'visa_requirements'
  ) then
    raise exception 'Fonte inválida.' using errcode = '22023';
  end if;

  v_scope := btrim(coalesce(p_scope, ''));
  if char_length(v_scope) < 1 or char_length(v_scope) > 80 then
    raise exception 'Âmbito inválido.' using errcode = '22023';
  end if;

  v_body := btrim(left(regexp_replace(regexp_replace(coalesce(p_body, ''), '[[:cntrl:]]', ' ', 'g'),
    '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '', 'g'), 2000));
  if char_length(v_body) < 1 then
    raise exception 'Texto inválido.' using errcode = '22023';
  end if;

  insert into public.ai_source_facts (source_key, scope, body, fetched_at)
  values (v_source, v_scope, v_body, now())
  on conflict (source_key, scope) do update
    set body = excluded.body, fetched_at = excluded.fetched_at
  returning * into v_row;

  return jsonb_build_object(
    'source_key', v_row.source_key,
    'scope', v_row.scope,
    'body', v_row.body,
    'fetched_at', v_row.fetched_at
  );
end;
$$;

revoke all on function public.ai_source_facts_admin_list() from public, anon, service_role;
grant execute on function public.ai_source_facts_admin_list() to authenticated;

revoke all on function public.ai_source_facts_admin_upsert(text, text, text) from public, anon, service_role;
grant execute on function public.ai_source_facts_admin_upsert(text, text, text) to authenticated;
