-- The session pulse also carries the caller's next booked session: the countdown five minutes before it.
--
-- WHY. The owner, 2026-10-22: five minutes before a session starts, both people see a glass countdown
-- with "Entrar" wherever they are on the platform; a session that is not video opens in the chat with
-- the time counting; nothing starts before the time; the call hangs up by itself at the end — "e não
-- pode pesar na plataforma". The browser therefore needs the next session's times without asking for
-- them: the session pulse already reaches every visible tab once a minute, answered at the edge from a
-- per-account cache (worker/session/pulse.ts), and the database is asked only on a cache miss — at most
-- every ten minutes per account, or when a notification is written for it (every booking request,
-- approval and cancellation writes one for the other party), or when the account itself just wrote a
-- booking (src/lib/bookings.ts invalidateScheduling asks past the cache).
--
-- WHAT.
--   1. session_next_session(): the caller's one approved booking, as the customer (bookings.user_id) or
--      as the specialist (the business they own), that has not ended and starts within the next day —
--      the soonest. Booking id, start, end, mode, the caller's role, the business, the other party
--      (account id and the name the platform shows them by) and the service's title. SECURITY INVOKER:
--      the caller's own row-level security decides what it can see, as for every pulse flag. Two
--      bounded index reads (bookings_user_starts_idx, bookings_open_business_starts_idx).
--   2. session_pulse() adds 'next_session' (that object, or null) beside its three flags, unchanged.
--      session_bootstrap() embeds session_pulse(), so it carries it too.
--
-- DEPLOY ORDER — this file LAST. The Worker's pulse route and the browser used to accept EXACTLY the
-- three flags; a fourth key reaching them would fail every pulse over to direct database reads. The
-- browser (src/lib/sessionPulseFetch.ts) and the Worker (worker/cache/sessionPulse.ts) of this release
-- accept the optional key; ship them first.
--
-- ROLLBACK. Re-run session_pulse() from 20261005330000_session_bootstrap_and_pulse.sql, then
--   drop function public.session_next_session();

set local lock_timeout = '5s';

create or replace function public.session_next_session()
returns jsonb
language sql
stable
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
           'booking_id', n.id,
           'starts_at', n.starts_at,
           'ends_at', n.ends_at,
           'mode', n.mode,
           'role', n.role,
           'business_id', n.business_id,
           'counterpart_id', n.counterpart_id,
           'counterpart_name', n.counterpart_name,
           'service_title', n.service_title)
    from (
      -- As the customer: the specialist (the business's owner) is the other party.
      (select b.id, b.starts_at, b.ends_at, b.mode, 'client'::text as role, b.business_id,
              bp.owner_id as counterpart_id,
              coalesce(nullif(btrim(bp.business_name), ''), nullif(btrim(bp.name), '')) as counterpart_name,
              coalesce(nullif(btrim(sv.title), ''), nullif(btrim(sv.name), '')) as service_title
         from public.bookings b
         join public.business_profiles bp on bp.id = b.business_id
         left join public.services sv on sv.id = b.service_id
        where b.user_id = auth.uid()
          and b.status = 'approved'
          -- A session lasts at most three hours: the lower bound keeps the index range short.
          and b.starts_at >= now() - interval '6 hours'
          and b.starts_at < now() + interval '1 day'
          and b.ends_at > now()
        order by b.starts_at
        limit 1)
      union all
      -- As the specialist: the customer is the other party.
      (select b.id, b.starts_at, b.ends_at, b.mode, 'mentor'::text, b.business_id,
              b.user_id,
              nullif(btrim(p.full_name), ''),
              coalesce(nullif(btrim(sv.title), ''), nullif(btrim(sv.name), ''))
         from public.business_profiles bp
         join public.bookings b on b.business_id = bp.id
         left join public.profiles p on p.id = b.user_id
         left join public.services sv on sv.id = b.service_id
        where bp.owner_id = auth.uid()
          and b.status = 'approved'
          and b.starts_at >= now() - interval '6 hours'
          and b.starts_at < now() + interval '1 day'
          and b.ends_at > now()
        order by b.starts_at
        limit 1)
    ) n
   where auth.uid() is not null
     and n.mode in ('video', 'standard')
     and n.counterpart_id is not null
   order by n.starts_at
   limit 1;
$$;

revoke all on function public.session_next_session() from public, anon, authenticated;
grant execute on function public.session_next_session() to authenticated, service_role;

create or replace function public.session_pulse()
returns jsonb
language sql
stable
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'unread_messages',
      exists (
        select 1 from public.direct_messages m
         where m.receiver_id = viewer.id and m.is_read = false
      )
      or exists (
        select 1 from public.admin_user_messages m
         where m.receiver_id = viewer.id and m.is_read = false
      ),
    'unread_notifications',
      exists (
        select 1 from public.notifications n
         where n.user_id = viewer.id and n.is_read = false
      ),
    'pending_compliance',
      exists (
        select 1 from public.compliance_demands d
         where d.user_id = viewer.id and d.status = 'pending'
      ),
    -- The countdown's session (20261022150000): null when there is none.
    'next_session', public.session_next_session()
  )
  from (select auth.uid() as id) viewer
  where viewer.id is not null;
$$;

revoke all on function public.session_pulse() from public, anon, authenticated;
grant execute on function public.session_pulse() to authenticated, service_role;

-- Fail loudly if the result is not what this file promises.
do $check$
declare
  f text;
begin
  foreach f in array array['public.session_next_session()', 'public.session_pulse()'] loop
    if has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute') then
      raise exception '% must be executable by authenticated and not by anon', f;
    end if;
  end loop;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname in ('session_next_session', 'session_pulse')
                and (p.prosecdef or p.provolatile <> 's' or p.proconfig is distinct from array['search_path=pg_catalog, public'])) then
    raise exception 'session_next_session and session_pulse must stay STABLE SECURITY INVOKER with their search_path';
  end if;
end
$check$;

notify pgrst, 'reload schema';
