#!/usr/bin/env node
/**
 * Reports the Fase 3 backup gate from production ops_backup_runs.
 *
 * Gate (BACKUP_RESTORE.md / AUDIT): ≥3 daily cron OK + ≥1 weekly cron OK +
 * ≥1 restore_test OK. This script never DROP/DELETEs anything.
 *
 *   node scripts/ops-backup-gate.mjs
 *   node scripts/ops-backup-gate.mjs --json
 *
 * Needs SUPABASE_ACCESS_TOKEN (Management API SQL) for project aqntoiismiwfjnknjhyk.
 */
import process from 'node:process';

const PROJECT_REF = 'aqntoiismiwfjnknjhyk';
const NEED_DAILY = 3;
const NEED_WEEKLY = 1;
const NEED_RESTORE = 1;

function usage() {
  console.log('ops-backup-gate — reports Fase 3 readiness (read-only)');
}

async function query(token, sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Management SQL ${res.status}: ${text.slice(0, 400)}`);
  return JSON.parse(text);
}

async function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has('-h') || args.has('--help')) {
    usage();
    process.exit(0);
  }
  const asJson = args.has('--json');
  const token = process.env.SUPABASE_ACCESS_TOKEN?.trim();
  if (!token) {
    console.error('MISSING SUPABASE_ACCESS_TOKEN (run node scripts/cloud-agent-secrets.mjs --require-sql)');
    process.exit(2);
  }

  const counts = (
    await query(
      token,
      `select
        count(*) filter (where type = 'daily' and status = 'ok' and triggered_by = 'cron')::int as daily_cron_ok,
        count(*) filter (where type = 'weekly' and status = 'ok' and triggered_by = 'cron')::int as weekly_cron_ok,
        count(*) filter (where type = 'restore_test' and status = 'ok')::int as restore_ok
      from public.ops_backup_runs`,
    )
  )[0];

  const recent = await query(
    token,
    `select type, status, triggered_by,
            to_char(started_at at time zone 'Europe/Lisbon', 'YYYY-MM-DD HH24:MI') as started_lisbon,
            tables_count, size_bytes
     from public.ops_backup_runs
     order by started_at desc
     limit 12`,
  );

  const dailyOk = Number(counts.daily_cron_ok) || 0;
  const weeklyOk = Number(counts.weekly_cron_ok) || 0;
  const restoreOk = Number(counts.restore_ok) || 0;
  const ready =
    dailyOk >= NEED_DAILY && weeklyOk >= NEED_WEEKLY && restoreOk >= NEED_RESTORE;

  const report = {
    gate: 'Fase 3 backup gate',
    ready,
    needs_written_approval: true,
    required: { daily_cron_ok: NEED_DAILY, weekly_cron_ok: NEED_WEEKLY, restore_ok: NEED_RESTORE },
    current: { daily_cron_ok: dailyOk, weekly_cron_ok: weeklyOk, restore_ok: restoreOk },
    remaining: {
      daily_cron_ok: Math.max(0, NEED_DAILY - dailyOk),
      weekly_cron_ok: Math.max(0, NEED_WEEKLY - weeklyOk),
      restore_ok: Math.max(0, NEED_RESTORE - restoreOk),
    },
    next_crons_utc: {
      daily: '0 2 * * *',
      weekly: '0 3 * * sun (+ restore-test)',
      retention: '0 4 * * *',
    },
    recent_runs_europe_lisbon: recent,
    note: 'No DROP/DELETE until ready === true AND written owner approval for Fase 3.',
  };

  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`ops-backup-gate: ${ready ? 'READY (still needs written approval)' : 'NOT READY'}`);
    console.log(
      `  daily cron OK   ${dailyOk}/${NEED_DAILY}  (need ${report.remaining.daily_cron_ok} more)`,
    );
    console.log(
      `  weekly cron OK  ${weeklyOk}/${NEED_WEEKLY}  (need ${report.remaining.weekly_cron_ok} more)`,
    );
    console.log(
      `  restore_test OK ${restoreOk}/${NEED_RESTORE}  (need ${report.remaining.restore_ok} more)`,
    );
    console.log('  recent (Europe/Lisbon):');
    for (const row of recent.slice(0, 8)) {
      console.log(
        `    ${row.started_lisbon}  ${row.type}/${row.status}  by=${row.triggered_by}` +
          (row.tables_count != null ? `  tables=${row.tables_count}` : '') +
          (row.size_bytes != null ? `  bytes=${row.size_bytes}` : ''),
      );
    }
  }

  process.exit(ready ? 0 : 1);
}

main().catch((err) => {
  console.error(String(err?.stack || err));
  process.exit(1);
});
