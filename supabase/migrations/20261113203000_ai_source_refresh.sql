-- Weekly public facts the assistant reads. Apify writes them from the Worker cron, or when
-- staff order an update. A conversation never starts a scrape and never writes this table.
-- A row is a stored public extract, not a cited law, a price, a HIMMIH job or a person's case.

create table if not exists public.ai_source_facts (
  source_key text not null check (source_key in ('travel_advisories', 'eurostat', 'us_courts', 'uscis', 'official_page')),
  scope text not null check (char_length(scope) between 1 and 80),
  body text not null check (char_length(body) between 1 and 2000),
  fetched_at timestamptz not null default now(),
  primary key (source_key, scope)
);

alter table public.ai_source_facts enable row level security;
revoke all on public.ai_source_facts from public, anon, authenticated, service_role;
grant select on public.ai_source_facts to authenticated;

drop policy if exists ai_source_facts_read on public.ai_source_facts;
create policy ai_source_facts_read on public.ai_source_facts
  for select to authenticated
  using (true);

create table if not exists public.ai_source_orders (
  id uuid primary key default gen_random_uuid(),
  status text not null check (status in ('ordered', 'done')),
  ordered_at timestamptz not null default now(),
  ordered_by uuid references public.profiles(id) on delete set null,
  finished_at timestamptz,
  step integer not null default 0 check (step between 0 and 20),
  note text check (note is null or char_length(note) <= 200)
);

create unique index if not exists ai_source_orders_one_open
  on public.ai_source_orders (status)
  where status = 'ordered';

alter table public.ai_source_orders enable row level security;
revoke all on public.ai_source_orders from public, anon, authenticated, service_role;

create or replace function public.ai_source_refresh_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_last timestamptz;
begin
  if auth.uid() is null or not public.ai_can_manage() then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  select max(finished_at) into v_last from public.ai_source_orders where status = 'done';
  return jsonb_build_object(
    'open', exists (select 1 from public.ai_source_orders where status = 'ordered'),
    'last_done_at', v_last,
    'next_at', case when v_last is null then null else v_last + interval '7 days' end,
    'fresh', v_last is not null and v_last > now() - interval '7 days'
  );
end;
$$;

create or replace function public.ai_source_refresh_order()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_status jsonb;
begin
  v_status := public.ai_source_refresh_status();
  if coalesce((v_status ->> 'open')::boolean, false) then
    return v_status || jsonb_build_object('accepted', false, 'reason', 'already');
  end if;
  if coalesce((v_status ->> 'fresh')::boolean, false) then
    return v_status || jsonb_build_object('accepted', false, 'reason', 'week');
  end if;
  begin
    insert into public.ai_source_orders (status, ordered_by) values ('ordered', auth.uid());
  exception when unique_violation then
    return public.ai_source_refresh_status() || jsonb_build_object('accepted', false, 'reason', 'already');
  end;
  return public.ai_source_refresh_status() || jsonb_build_object('accepted', true, 'reason', 'ordered');
end;
$$;

-- The cron's only door. One open order; a week after the last finished run, the next tick opens one.
create or replace function public.ai_source_refresh_claim()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
  v_step integer;
  v_last timestamptz;
begin
  select o.id, o.step into v_id, v_step
    from public.ai_source_orders o
   where o.status = 'ordered'
   order by o.ordered_at
   limit 1
   for update skip locked;
  if v_id is null then
    select max(finished_at) into v_last from public.ai_source_orders where status = 'done';
    if v_last is not null and v_last > now() - interval '7 days' then
      return jsonb_build_object('due', false);
    end if;
    begin
      insert into public.ai_source_orders (status) values ('ordered') returning id, step into v_id, v_step;
    exception when unique_violation then
      return jsonb_build_object('due', false);
    end;
  end if;
  return jsonb_build_object('due', true, 'order_id', v_id, 'step', v_step);
end;
$$;

-- Stores one redacted extract and moves the order forward. An empty body does not replace a fact.
-- Nine steps close the order even if the Worker forgets to finish it.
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
  if p_order is null or p_source not in ('travel_advisories', 'eurostat', 'us_courts', 'uscis', 'official_page') then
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
  update public.ai_source_orders
     set step = step + 1,
         status = case when coalesce(p_finish, false) or step + 1 >= 9 then 'done' else status end,
         finished_at = case when coalesce(p_finish, false) or step + 1 >= 9 then now() else finished_at end
   where id = p_order and status = 'ordered'
  returning step, (status = 'done') into v_step, v_done;
  return jsonb_build_object('step', v_step, 'done', coalesce(v_done, false));
end;
$$;

revoke all on function public.ai_source_refresh_status() from public, anon, service_role;
grant execute on function public.ai_source_refresh_status() to authenticated;

revoke all on function public.ai_source_refresh_order() from public, anon, service_role;
grant execute on function public.ai_source_refresh_order() to authenticated;

revoke all on function public.ai_source_refresh_claim() from public, anon, authenticated;
grant execute on function public.ai_source_refresh_claim() to service_role;

revoke all on function public.ai_source_refresh_store(uuid, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.ai_source_refresh_store(uuid, text, text, text, boolean) to service_role;
