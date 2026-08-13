-- worker_roster()'s RETURN QUERY column `worker_id` collided with the
-- unqualified `worker_id` inside its own lateral subquery — PL/pgSQL couldn't
-- tell whether it meant the function's OUT parameter or the table column.
-- Found by behavioral testing (impersonating a real admin and calling it).

create or replace function public.worker_roster()
returns table (
  worker_id uuid,
  full_name text,
  email text,
  avatar_url text,
  permissions jsonb,
  is_active boolean,
  created_at timestamptz,
  last_login_at timestamptz,
  login_count bigint
)
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  return query
  select
    w.id, p.full_name, p.email, p.avatar_url, w.permissions, w.is_active, w.created_at,
    l.last_login_at, coalesce(l.login_count, 0)
  from public.workers w
  join public.profiles p on p.id = w.id
  left join lateral (
    select max(h.logged_in_at) as last_login_at, count(*) as login_count
    from public.worker_login_history h where h.worker_id = w.id
  ) l on true
  order by p.full_name;
end;
$$;

revoke all on function public.worker_roster() from public, anon;
grant execute on function public.worker_roster() to authenticated;
