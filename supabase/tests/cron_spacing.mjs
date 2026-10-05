#!/usr/bin/env node
/**
 * Scheduled jobs — never two in the same minute.
 *
 *   node supabase/tests/cron_spacing.mjs
 *
 * Every pg_cron job runs on its own connection. On 2026-08-07 scheduled jobs piling onto a
 * 60-connection instance took the site down, and the architecture audit of 2026-10-05 found
 * two jobs sharing every fifth minute again. Migration 20261005312000 spread them out; this
 * is what keeps the next job someone adds from quietly landing on an occupied minute.
 *
 * Read-only: one SELECT of the schedules against the live database. No job is run or changed.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';

function accessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  try {
    return JSON.parse(readFileSync(`${REPO}/.mcp.json`, 'utf8'))
      .mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
  } catch {
    console.error('No SUPABASE_ACCESS_TOKEN in the environment and no .mcp.json to read it from.');
    process.exit(2);
  }
}

/** The minutes of the day (0–1439) a schedule fires, or null when it is in a form not read here. */
export function firingMinutes(schedule) {
  const fields = schedule.trim().split(/\s+/);
  if (fields.length !== 5 || fields.slice(2).some((field) => field !== '*')) return null;
  const [minuteField, hourField] = fields;
  const expand = (field, size) => {
    const all = Array.from({ length: size }, (_, i) => i);
    if (field === '*') return all;
    if (/^\d+$/.test(field)) return Number(field) < size ? [Number(field)] : null;
    if (/^\*\/\d+$/.test(field)) {
      const step = Number(field.split('/')[1]);
      return step > 0 ? all.filter((value) => value % step === 0) : null;
    }
    if (/^\d+-\d+\/\d+$/.test(field)) {
      const [range, stepText] = field.split('/');
      const [from, to] = range.split('-').map(Number);
      const step = Number(stepText);
      return step > 0 ? all.filter((value) => value >= from && value <= to && (value - from) % step === 0) : null;
    }
    return null;
  };
  const minutes = expand(minuteField, 60);
  const hours = expand(hourField, 24);
  if (!minutes || !hours) return null;
  return hours.flatMap((hour) => minutes.map((minute) => hour * 60 + minute));
}

/** Pairs of jobs that can fire in the same minute, and jobs whose schedule could not be read. */
export function spacingProblems(jobs) {
  const unread = [];
  const at = new Map();
  for (const job of jobs) {
    const minutes = firingMinutes(job.schedule);
    if (!minutes) { unread.push(job.jobname); continue; }
    for (const minute of minutes) at.set(minute, [...(at.get(minute) ?? []), job.jobname]);
  }
  const shared = new Map();
  for (const [minute, names] of at) {
    if (names.length < 2) continue;
    const key = [...names].sort().join(' + ');
    if (!shared.has(key)) shared.set(key, minute);
  }
  return {
    unread,
    collisions: [...shared].map(([names, minute]) =>
      `${names} at ${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'select jobname, schedule from cron.job where active order by jobname' }),
  });
  const text = await res.text();
  if (!res.ok) { console.error(text.slice(0, 500)); process.exit(2); }
  const jobs = JSON.parse(text);
  const { unread, collisions } = spacingProblems(jobs);

  console.log(`\nSCHEDULED JOBS (${jobs.length} active)`);
  for (const job of jobs) console.log(`  ${job.schedule.padEnd(16)} ${job.jobname}`);
  console.log(`\n  ${unread.length === 0 ? 'PASS' : 'FAIL'}  every schedule can be read${unread.length ? `: ${unread.join(', ')}` : ''}`);
  console.log(`  ${collisions.length === 0 ? 'PASS' : 'FAIL'}  no two jobs share a minute`);
  for (const collision of collisions) console.log(`        ${collision}`);
  process.exit(unread.length === 0 && collisions.length === 0 ? 0 : 1);
}
