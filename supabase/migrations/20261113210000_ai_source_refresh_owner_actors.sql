-- Owner Actors: FCDO, Itamaraty, Africa visa portals, visa requirements by country.
-- Extends the weekly base. Conversation still never starts a scrape.

alter table public.ai_source_facts
  drop constraint if exists ai_source_facts_source_key_check;

alter table public.ai_source_facts
  add constraint ai_source_facts_source_key_check
  check (source_key in (
    'travel_advisories', 'eurostat', 'us_courts', 'uscis', 'official_page',
    'fcdo_advice', 'itamaraty_advice', 'africa_visa_portals', 'visa_requirements'
  ));

create or replace function public.ai_source_refresh_store(
  p_order uuid,
  p_source text,
  p_scope text,
  p_body text,
  p_finish boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_body text;
  v_scope text;
  v_step integer;
  v_done boolean;
begin
  if p_order is null or p_source not in (
    'travel_advisories', 'eurostat', 'us_courts', 'uscis', 'official_page',
    'fcdo_advice', 'itamaraty_advice', 'africa_visa_portals', 'visa_requirements'
  ) then
    raise exception 'Fonte inválida.' using errcode = '22023';
  end if;
  v_scope := btrim(coalesce(p_scope, ''));
  v_body := btrim(left(regexp_replace(regexp_replace(coalesce(p_body, ''), '[[:cntrl:]]', ' ', 'g'),
    '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '', 'g'), 2000));
  if char_length(v_body) >= 1 and char_length(v_scope) between 1 and 80 then
    insert into public.ai_source_facts (source_key, scope, body, fetched_at)
    values (p_source, v_scope, v_body, now())
    on conflict (source_key, scope) do update
      set body = excluded.body, fetched_at = excluded.fetched_at;
  end if;
  -- Safety net: finish when the Worker says so, or after 20 steps (catalog ceiling).
  update public.ai_source_orders
     set step = step + 1,
         status = case when coalesce(p_finish, false) or step + 1 >= 20 then 'done' else status end,
         finished_at = case when coalesce(p_finish, false) or step + 1 >= 20 then now() else finished_at end
   where id = p_order and status = 'ordered'
  returning step, (status = 'done') into v_step, v_done;
  return jsonb_build_object('step', v_step, 'done', coalesce(v_done, false));
end;
$$;

revoke all on function public.ai_source_refresh_store(uuid, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.ai_source_refresh_store(uuid, text, text, text, boolean) to service_role;
