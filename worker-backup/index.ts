/**
 * himmih-backup — dedicated backup Worker (never inside the main API Worker).
 * Daily 02:00 UTC critical+schema; weekly Sunday 03:00 UTC full logical dump;
 * admin-only manual run + restore-test. Objects land encrypted in R2.
 */
import { alertAdmin } from './alert';
import { COST_ALERT_BYTES, COST_STOP_WEEKLY_BYTES } from './constants';
import { runCriticalBackup } from './dump';
import { deleteExpiredByPathDate, makeSignedDownload, sumPrefixBytes, verifySignedDownload } from './r2';
import { runRestoreTest } from './restoreTest';
import { serviceRpc, userRpc } from './supabase';

export interface Env {
  BACKUPS: R2Bucket;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  SUPABASE_ACCESS_TOKEN: string;
  BACKUP_ENCRYPTION_KEY: string;
  SIGNING_SECRET: string;
  BACKUP_ALERT_WEBHOOK_URL?: string;
  PROJECT_REF?: string;
  /** Optional: when set, allows POST /api/backup/run with header X-Backup-Smoke (ops smoke only). */
  BACKUP_SMOKE_TOKEN?: string;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function bearer(request: Request): string | null {
  const h = request.headers.get('Authorization');
  if (!h) return null;
  const m = /^Bearer\s+(.+)$/i.exec(h.trim());
  return m?.[1]?.trim() || null;
}

async function requireAdmin(request: Request, env: Env): Promise<Response | null> {
  const token = bearer(request);
  if (!token) return json(401, { error: 'unauthorized' });
  const admin = await userRpc<boolean>(env, 'is_admin', {}, token);
  if (!admin.ok || admin.data !== true) return json(403, { error: 'forbidden' });
  return null;
}

async function startRun(
  env: Env,
  type: string,
  triggeredBy: string,
  reason?: string,
  restoreTest = false,
): Promise<string | null> {
  const started = await serviceRpc<string>(env, 'ops_backup_run_start', {
    p_type: type,
    p_triggered_by: triggeredBy,
    p_reason: reason ?? null,
    p_restore_test: restoreTest,
  });
  if (!started.ok) {
    console.log(JSON.stringify({ event: 'backup_run_start_failed', error: started.error }));
    return null;
  }
  // PostgREST may return a bare UUID string or JSON-encoded string.
  const id = typeof started.data === 'string' ? started.data.replace(/^"|"$/g, '') : String(started.data);
  return id;
}

async function finishRun(
  env: Env,
  id: string | null,
  status: 'ok' | 'failed' | 'untrusted' | 'skipped',
  fields: Record<string, unknown> = {},
): Promise<void> {
  if (!id) return;
  await serviceRpc(env, 'ops_backup_run_finish', {
    p_id: id,
    p_status: status,
    p_file_path: fields.file_path ?? null,
    p_size_bytes: fields.size_bytes ?? null,
    p_checksum: fields.checksum ?? null,
    p_tables_count: fields.tables_count ?? null,
    p_error_message: fields.error_message ?? null,
    p_meta: fields.meta ?? {},
  });
}

async function executeBackup(
  env: Env,
  kind: 'daily' | 'weekly' | 'manual',
  triggeredBy: string,
  reason?: string,
): Promise<{ ok: boolean; error?: string; meta?: Record<string, unknown> }> {
  const runId = await startRun(env, kind === 'manual' ? 'manual' : kind, triggeredBy, reason);
  try {
    const used = await sumPrefixBytes(env.BACKUPS, '');
    if (used > COST_ALERT_BYTES) {
      await alertAdmin(env, 'backup store > 50GiB', { usedBytes: used });
    }
    if (kind === 'weekly' && used > COST_STOP_WEEKLY_BYTES) {
      await finishRun(env, runId, 'skipped', {
        error_message: 'weekly skipped: store > 100GiB',
        meta: { usedBytes: used },
      });
      await alertAdmin(env, 'weekly full stopped (>100GiB)', { usedBytes: used });
      return { ok: true, meta: { skipped: true, usedBytes: used } };
    }

    const artifacts = await runCriticalBackup(env, kind);
    if (artifacts.skippedWeekly) {
      await finishRun(env, runId, 'skipped', {
        error_message: artifacts.skipReason,
        tables_count: artifacts.tablesCount,
        size_bytes: artifacts.totalBytes,
        file_path: artifacts.files.map((f) => f.key).join(','),
        meta: { files: artifacts.files },
      });
      await alertAdmin(env, 'weekly full skipped', { reason: artifacts.skipReason });
      return { ok: true, meta: { skipped: true, reason: artifacts.skipReason } };
    }

    const primary = artifacts.files.find((f) => f.key.includes('data-critical')) || artifacts.files[0];
    await finishRun(env, runId, 'ok', {
      file_path: artifacts.files.map((f) => f.key).join('\n'),
      size_bytes: artifacts.totalBytes,
      checksum: primary?.checksum ?? null,
      tables_count: artifacts.tablesCount,
      meta: { files: artifacts.files, day: artifacts.day },
    });
    return { ok: true, meta: { files: artifacts.files, tablesCount: artifacts.tablesCount } };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : 'backup_failed';
    await finishRun(env, runId, 'failed', { error_message: message });
    await alertAdmin(env, `backup ${kind} FAILED`, { error: message, triggeredBy });
    return { ok: false, error: message };
  }
}

async function executeRestoreTest(env: Env, triggeredBy: string): Promise<{ ok: boolean; error?: string; checks?: unknown }> {
  const runId = await startRun(env, 'restore_test', triggeredBy, undefined, true);
  try {
    const result = await runRestoreTest(env);
    if (!result.ok) {
      await finishRun(env, runId, 'untrusted', {
        error_message: result.error || 'restore_test_failed',
        meta: result.checks,
      });
      await alertAdmin(env, 'RESTORE TEST FAILED — backup UNTRUSTED', { error: result.error, checks: result.checks });
      return { ok: false, error: result.error, checks: result.checks };
    }
    await finishRun(env, runId, 'ok', {
      meta: result.checks,
      file_path: result.schema,
    });
    return { ok: true, checks: result.checks };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : 'restore_test_failed';
    await finishRun(env, runId, 'untrusted', { error_message: message });
    await alertAdmin(env, 'RESTORE TEST FAILED — backup UNTRUSTED', { error: message });
    return { ok: false, error: message };
  }
}

async function executeRetention(env: Env): Promise<void> {
  const runId = await startRun(env, 'retention', 'cron');
  try {
    const daily = await deleteExpiredByPathDate(env.BACKUPS, 'supabase/daily/', 30);
    const weekly = await deleteExpiredByPathDate(env.BACKUPS, 'supabase/weekly/', 90);
    const logs = await deleteExpiredByPathDate(env.BACKUPS, 'logs/', 180);
    const manifests = await deleteExpiredByPathDate(env.BACKUPS, 'r2-manifest/', 180);
    await finishRun(env, runId, 'ok', {
      meta: { daily, weekly, logs, manifests },
      tables_count: daily + weekly + logs + manifests,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : 'retention_failed';
    await finishRun(env, runId, 'failed', { error_message: message });
    await alertAdmin(env, 'backup retention FAILED', { error: message });
  }
}

async function handleFetch(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;

  if (pathname === '/api/backup/health' && request.method === 'GET') {
    return json(200, { ok: true, service: 'himmih-backup' });
  }

  if (pathname === '/api/backup/download' && request.method === 'GET') {
    // Signed URL alone is not enough — still require admin JWT (prompt: only admin).
    const gate = await requireAdmin(request, env);
    if (gate) return gate;
    const key = url.searchParams.get('key') || '';
    const exp = url.searchParams.get('exp') || '';
    const sig = url.searchParams.get('sig') || '';
    if (!key || !(await verifySignedDownload(key, exp, sig, env.SIGNING_SECRET))) {
      return json(403, { error: 'invalid_or_expired_signature' });
    }
    if (key.includes('..') || key.startsWith('/')) return json(400, { error: 'bad_key' });
    const obj = await env.BACKUPS.get(key);
    if (!obj) return json(404, { error: 'not_found' });
    console.log(JSON.stringify({ event: 'backup_download', key: key.slice(0, 120) }));
    return new Response(obj.body, {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'no-store',
        'Content-Disposition': `attachment; filename="${key.split('/').pop()}"`,
      },
    });
  }

  if (pathname === '/api/backup/runs' && request.method === 'GET') {
    const gate = await requireAdmin(request, env);
    if (gate) return gate;
    const token = bearer(request)!;
    const listed = await userRpc(env, 'ops_backup_runs_list', { p_limit: 30 }, token);
    if (!listed.ok) return json(listed.status >= 400 ? listed.status : 500, { error: listed.error });
    return json(200, { runs: listed.data });
  }

  if (pathname === '/api/backup/sign' && request.method === 'POST') {
    const gate = await requireAdmin(request, env);
    if (gate) return gate;
    const body = (await request.json().catch(() => null)) as { key?: string } | null;
    const key = body?.key?.trim() || '';
    if (!key || key.includes('..')) return json(400, { error: 'bad_key' });
    const head = await env.BACKUPS.head(key);
    if (!head) return json(404, { error: 'not_found' });
    const signed = await makeSignedDownload(url.origin, key, env.SIGNING_SECRET);
    console.log(JSON.stringify({ event: 'backup_sign', key: key.slice(0, 120) }));
    return json(200, signed);
  }

  if (pathname === '/api/backup/run' && request.method === 'POST') {
    const smoke = env.BACKUP_SMOKE_TOKEN?.trim();
    const smokeHeader = request.headers.get('X-Backup-Smoke')?.trim();
    const smokeOk = Boolean(smoke && smokeHeader && smokeHeader === smoke);
    if (!smokeOk) {
      const gate = await requireAdmin(request, env);
      if (gate) return gate;
    }
    const reason = url.searchParams.get('reason') || (smokeOk ? 'smoke' : 'manual');
    const kindParam = url.searchParams.get('kind');
    const kind = kindParam === 'weekly' ? 'weekly' : 'manual';
    const result = await executeBackup(env, kind, smokeOk ? 'smoke' : 'admin', reason);
    return json(result.ok ? 200 : 500, result);
  }

  if (pathname === '/api/backup/restore-test' && request.method === 'POST') {
    const smoke = env.BACKUP_SMOKE_TOKEN?.trim();
    const smokeHeader = request.headers.get('X-Backup-Smoke')?.trim();
    const smokeOk = Boolean(smoke && smokeHeader && smokeHeader === smoke);
    if (!smokeOk) {
      const gate = await requireAdmin(request, env);
      if (gate) return gate;
    }
    // is_admin() already requires staff_second_factor_ok() in the database for non-smoke calls.
    const result = await executeRestoreTest(env, smokeOk ? 'smoke' : 'admin');
    return json(result.ok ? 200 : 500, result);
  }

  return json(404, { error: 'not_found' });
}

/** Map a cron expression (from the ScheduledEvent) to a job kind. Prefer `cron` over wall-clock so test triggers work. */
function cronKindFromExpression(cron: string | undefined): 'daily' | 'weekly' | 'retention' | null {
  const c = (cron || '').trim().toLowerCase();
  if (c === '0 2 * * *') return 'daily';
  if (c === '0 3 * * sun' || c === '0 3 * * 0' || c === '0 3 * * 7') return 'weekly';
  if (c === '0 4 * * *') return 'retention';
  return null;
}

function cronKind(scheduledTime: number, cron?: string): 'daily' | 'weekly' | 'retention' | null {
  const fromExpr = cronKindFromExpression(cron);
  if (fromExpr) return fromExpr;
  const d = new Date(scheduledTime);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const dow = d.getUTCDay(); // 0 Sunday
  if (hour === 4 && minute < 10) return 'retention';
  if (dow === 0 && hour === 3 && minute < 10) return 'weekly';
  if (hour === 2 && minute < 10) return 'daily';
  return null;
}

async function handleScheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
  const kind = cronKind(controller.scheduledTime, controller.cron);
  if (!kind) return;
  // waitUntil keeps the cron handler under the schedule gateway time limit; work continues on I/O.
  if (kind === 'retention') {
    ctx.waitUntil(executeRetention(env));
    return;
  }
  if (kind === 'weekly') {
    ctx.waitUntil(
      (async () => {
        await executeBackup(env, 'weekly', 'cron');
        await executeRestoreTest(env, 'cron');
      })(),
    );
    return;
  }
  // Daily also runs restore-test so each night proves decrypt+checksum (weekly still does both).
  ctx.waitUntil(
    (async () => {
      await executeBackup(env, 'daily', 'cron');
      await executeRestoreTest(env, 'cron');
    })(),
  );
}

export default {
  fetch: handleFetch,
  scheduled: handleScheduled,
} satisfies ExportedHandler<Env>;

export const __test = { cronKind, requireAdmin, executeBackup, executeRestoreTest };
