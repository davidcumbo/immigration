-- Scheduled jobs: never two in the same minute.
--
-- Architecture audit of 2026-10-05 (finding "two scheduled jobs run in the same minute"), and
-- the rule this project learned on 2026-08-07, when scheduled jobs piling onto a 60-connection
-- instance took the site down: every pg_cron job runs on its own connection, so jobs that
-- share a minute compete for connections and CPU exactly when all of them are at work.
--
-- Before: booking-reminders and ads-lifecycle-tick both ran at */5 — the same twelve minutes
-- of every hour; mark-event-no-shows and financial-recurring-billing both at 07:00; and every
-- daily job sat on a minute one of the five-minute jobs also uses (:00, :17, :30).
--
-- After: the three five-minute jobs take minutes 0, 2 and 4 of each five (the reminders, then
-- the e-mail dispatcher that sends what the reminders created, then Ads), and every daily job
-- moves to a minute ending in 1, 3, 6 or 8, which none of those three can ever be.
--
-- Only the schedules change. Job names, commands and frequencies stay exactly as they are,
-- which is why this uses cron.alter_job and does not restate any command.

do $$
declare
  r record;
  v_jobid bigint;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is not installed; nothing to reschedule';
    return;
  end if;

  for r in
    select * from (values
      ('ads-lifecycle-tick',         '4-59/5 * * * *'),  -- was */5, with booking-reminders
      ('delete-notifications-old',   '1 1 * * *'),       -- was 01:00
      ('delete-expired-topics',      '1 3 * * *'),       -- was 03:00
      ('delete-expired-turism-post', '1 4 * * *'),       -- was 04:00
      ('cleanup-expired-polls',      '18 4 * * *'),      -- was 04:17, with the e-mail dispatcher
      ('purge-cron-job-run-details', '31 5 * * *'),      -- was 05:30
      ('mark-event-no-shows',        '1 7 * * *'),       -- was 07:00, with recurring billing
      ('financial-recurring-billing','3 7 * * *'),       -- was 07:00
      ('journey-document-reminders', '1 9 * * *')        -- was 09:00
    ) as wanted(jobname, schedule)
  loop
    select jobid into v_jobid from cron.job where jobname = r.jobname;
    if v_jobid is null then
      raise notice 'job % does not exist here; skipped', r.jobname;
    else
      perform cron.alter_job(v_jobid, schedule := r.schedule);
    end if;
  end loop;
end;
$$;

-- The rule, checked against what is actually scheduled now. If any two active jobs can still
-- fire in the same minute — or a job is written in a form this check cannot read — the
-- migration fails and nothing above is kept.
do $$
declare
  v_collision text;
  v_unread text;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    return;
  end if;

  with jobs as (
    select jobname,
           split_part(btrim(schedule), ' ', 1) as m,
           split_part(btrim(schedule), ' ', 2) as h
      from cron.job
     where active
  ),
  firing as (
    select j.jobname, t.minute_of_day
      from jobs j
      cross join generate_series(0, 1439) as t(minute_of_day)
     where (j.h = '*' or (j.h ~ '^\d+$' and j.h::integer = t.minute_of_day / 60))
       and (
            j.m = '*'
         or (j.m ~ '^\d+$' and j.m::integer = t.minute_of_day % 60)
         or (j.m ~ '^\*/\d+$' and (t.minute_of_day % 60) % split_part(j.m, '/', 2)::integer = 0)
         or (j.m ~ '^\d+-\d+/\d+$'
             and (t.minute_of_day % 60) between split_part(split_part(j.m, '/', 1), '-', 1)::integer
                                            and split_part(split_part(j.m, '/', 1), '-', 2)::integer
             and ((t.minute_of_day % 60) - split_part(split_part(j.m, '/', 1), '-', 1)::integer)
                 % split_part(j.m, '/', 2)::integer = 0)
       )
  )
  select
    (select format('%s at %s:%s', string_agg(jobname, ' + ' order by jobname),
                   lpad((minute_of_day / 60)::text, 2, '0'), lpad((minute_of_day % 60)::text, 2, '0'))
       from firing group by minute_of_day having count(*) > 1 order by minute_of_day limit 1),
    (select string_agg(j.jobname, ', ' order by j.jobname)
       from jobs j where not exists (select 1 from firing f where f.jobname = j.jobname))
    into v_collision, v_unread;

  if v_unread is not null then
    raise exception 'scheduled job(s) written in a form the one-per-minute check cannot read: %', v_unread;
  end if;
  if v_collision is not null then
    raise exception 'scheduled jobs still share a minute: %', v_collision;
  end if;
end;
$$;
