import { describe, expect, it } from 'vitest';
import { firingMinutes, spacingProblems } from '../supabase/tests/cron_spacing.mjs';

/**
 * The rule the live check (supabase/tests/cron_spacing.mjs) and migration 20261005312000
 * enforce: no two scheduled jobs in the same minute. These pin the rule itself, against the
 * schedules production had before that migration and the ones it has after.
 */
const BEFORE = [
  { jobname: 'ads-lifecycle-tick', schedule: '*/5 * * * *' },
  { jobname: 'booking-reminders', schedule: '*/5 * * * *' },
  { jobname: 'cleanup-expired-polls', schedule: '17 4 * * *' },
  { jobname: 'delete-expired-topics', schedule: '0 3 * * *' },
  { jobname: 'delete-expired-turism-post', schedule: '0 4 * * *' },
  { jobname: 'delete-notifications-old', schedule: '0 1 * * *' },
  { jobname: 'dispatch-notification-emails', schedule: '2-59/5 * * * *' },
  { jobname: 'financial-recurring-billing', schedule: '0 7 * * *' },
  { jobname: 'journey-document-reminders', schedule: '0 9 * * *' },
  { jobname: 'mark-event-no-shows', schedule: '0 7 * * *' },
  { jobname: 'purge-cron-job-run-details', schedule: '30 5 * * *' },
];
const AFTER = [
  { jobname: 'ads-lifecycle-tick', schedule: '4-59/5 * * * *' },
  { jobname: 'booking-reminders', schedule: '*/5 * * * *' },
  { jobname: 'cleanup-expired-polls', schedule: '18 4 * * *' },
  { jobname: 'delete-expired-topics', schedule: '1 3 * * *' },
  { jobname: 'delete-expired-turism-post', schedule: '1 4 * * *' },
  { jobname: 'delete-notifications-old', schedule: '1 1 * * *' },
  { jobname: 'dispatch-notification-emails', schedule: '2-59/5 * * * *' },
  { jobname: 'financial-recurring-billing', schedule: '3 7 * * *' },
  { jobname: 'journey-document-reminders', schedule: '1 9 * * *' },
  { jobname: 'mark-event-no-shows', schedule: '1 7 * * *' },
  { jobname: 'purge-cron-job-run-details', schedule: '31 5 * * *' },
];

describe('when a schedule fires', () => {
  it('reads the four forms the project uses', () => {
    expect(firingMinutes('*/5 * * * *')).toHaveLength(288);
    expect(firingMinutes('*/5 * * * *')?.slice(0, 3)).toEqual([0, 5, 10]);
    expect(firingMinutes('2-59/5 * * * *')?.slice(0, 3)).toEqual([2, 7, 12]);
    expect(firingMinutes('4-59/5 * * * *')?.at(-1)).toBe(23 * 60 + 59);
    expect(firingMinutes('31 5 * * *')).toEqual([5 * 60 + 31]);
    expect(firingMinutes('* * * * *')).toHaveLength(1440);
  });

  it('does not guess at a form it cannot read', () => {
    expect(firingMinutes('7,37 * * * *')).toBeNull();
    expect(firingMinutes('0 9 * * 1')).toBeNull();
    expect(firingMinutes('@daily')).toBeNull();
    expect(firingMinutes('61 * * * *')).toBeNull();
    expect(firingMinutes('*/0 * * * *')).toBeNull();
  });
});

describe('never two jobs in the same minute', () => {
  it('finds what the audit found in the schedules production had', () => {
    const { collisions, unread } = spacingProblems(BEFORE);
    expect(unread).toEqual([]);
    // Each distinct group of jobs is reported once, at the first minute it happens.
    expect(collisions).toContain('ads-lifecycle-tick + booking-reminders at 00:00');
    expect(collisions).toContain('cleanup-expired-polls + dispatch-notification-emails at 04:17');
    const together = (...names) => collisions.some((c) => names.every((name) => c.includes(name)));
    expect(together('financial-recurring-billing', 'mark-event-no-shows', '07:00')).toBe(true);
    expect(together('purge-cron-job-run-details', 'booking-reminders', '05:30')).toBe(true);
    expect(together('delete-notifications-old', 'booking-reminders', '01:00')).toBe(true);
  });

  it('finds nothing in the schedules the migration leaves', () => {
    expect(spacingProblems(AFTER)).toEqual({ unread: [], collisions: [] });
  });

  it('keeps every job as often as it ran before', () => {
    for (const job of AFTER) {
      const before = BEFORE.find((other) => other.jobname === job.jobname);
      expect(firingMinutes(job.schedule)?.length, job.jobname).toBe(firingMinutes(before.schedule)?.length);
    }
  });

  it('reports a job it cannot read instead of passing it', () => {
    expect(spacingProblems([...AFTER, { jobname: 'odd-job', schedule: '7,37 * * * *' }]).unread).toEqual(['odd-job']);
  });

  it('catches a new job dropped onto an occupied minute', () => {
    const { collisions } = spacingProblems([...AFTER, { jobname: 'new-job', schedule: '*/10 * * * *' }]);
    expect(collisions).toEqual(['booking-reminders + new-job at 00:00']);
  });
});
