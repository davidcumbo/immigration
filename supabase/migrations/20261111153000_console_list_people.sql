-- Staff console people list at scale: never scan ~780k load-ramp rows.
-- Partial index + security-definer RPC so Utilizadores stays fast for real accounts.

create index if not exists profiles_console_people_created_at
  on public.profiles (created_at desc nulls last)
  where email is null
     or email not like 'load-ramp-%@himmih.internal';

create or replace function public.console_list_people(
  p_page int default 0,
  p_page_size int default 25,
  p_status text default 'all',
  p_search text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_ok boolean;
  v_limit int;
  v_offset int;
  v_total bigint;
  v_term text;
  v_rows jsonb;
begin
  v_ok := coalesce(public.is_admin(), false)
    or coalesce(public.worker_has_permission('users'), false)
    or coalesce(public.worker_has_permission('deactivated'), false);
  if not v_ok then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  v_limit := least(greatest(coalesce(p_page_size, 25), 1), 50);
  v_offset := greatest(coalesce(p_page, 0), 0) * v_limit;
  v_term := nullif(trim(both from coalesce(p_search, '')), '');
  if v_term is not null and char_length(v_term) > 80 then
    v_term := left(v_term, 80);
  end if;

  with base as (
    select
      p.id,
      p.full_name,
      p.email,
      p.avatar_url,
      p.status,
      p.is_banned,
      p.created_at,
      p.deactivated_until,
      p.username
    from public.profiles p
    where (p.email is null or p.email not like 'load-ramp-%@himmih.internal')
      and (
        case
          when coalesce(p_status, 'all') = 'banned' then (p.is_banned is true or p.status = 'banned')
          when coalesce(p_status, 'all') = 'all' then true
          else (p.status = p_status and coalesce(p.is_banned, false) is not true)
        end
      )
      and (
        v_term is null
        or p.full_name ilike '%' || v_term || '%'
        or p.email ilike '%' || v_term || '%'
        or p.username ilike '%' || v_term || '%'
      )
  ),
  counted as (
    select count(*)::bigint as n from base
  ),
  page as (
    select
      b.id,
      b.full_name,
      b.email,
      b.avatar_url,
      case when b.is_banned is true then 'banned' else coalesce(b.status, 'active') end as status,
      b.created_at,
      b.deactivated_until
    from base b
    order by b.created_at desc nulls last, b.id desc
    limit v_limit
    offset v_offset
  )
  select jsonb_build_object(
    'total', (select n from counted),
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc nulls last, id desc) from page), '[]'::jsonb)
  )
  into v_rows;

  return v_rows;
end;
$fn$;

revoke all on function public.console_list_people(int, int, text, text) from public, anon;
grant execute on function public.console_list_people(int, int, text, text) to authenticated;

comment on function public.console_list_people(int, int, text, text) is
  'Staff Utilizadores list: excludes load-ramp test accounts; paginated; authz via is_admin/worker users|deactivated.';
