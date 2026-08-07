-- Auto-mark 'inscrito' registrations as 'nao_compareceu' once the event has
-- ended, instead of relying on the organizer to do it manually. Scheduled
-- once daily (owner asked 2026-08-07 to keep every cron job on the Micro-tier
-- instance to a daily cadence) — a no-show doesn't need real-time precision.
create or replace function public.mark_event_no_shows()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.event_participants ep
  set status = 'nao_compareceu'
  from public.events e
  where ep.event_id = e.id
    and ep.status = 'inscrito'
    and (e.event_date::timestamptz + coalesce(e.end_time, e.start_time)) < now();
end;
$$;

revoke all on function public.mark_event_no_shows() from public, anon, authenticated;

select cron.schedule(
  'mark-event-no-shows',
  '0 7 * * *',
  $$ select public.mark_event_no_shows(); $$
);
