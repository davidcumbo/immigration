import {
  BACKUP_ENV_VAR_NAMES,
  CRITICAL_TABLES,
  MAX_ROWS_PER_TABLE,
  MAX_TABLE_PAGES,
  PAGE_SIZE,
  SETTINGS_TABLES,
  WEEKLY_EXCLUDE_TABLES,
} from './constants';
import { putEncryptedObject, sumPrefixBytes, type PutResult } from './r2';
import { fetchTablePage, managementSql, type BackupDbEnv } from './supabase';

export interface DumpEnv extends BackupDbEnv {
  BACKUP_ENCRYPTION_KEY: string;
  BACKUPS: R2Bucket;
}

function utcDate(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function isoWeek(d = new Date()): string {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function sqlLiteral(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'object') {
    return `'${JSON.stringify(value).replace(/'/g, "''")}'::jsonb`;
  }
  return `'${String(value).replace(/'/g, "''")}'`;
}

function rowsToInsertSql(table: string, rows: Record<string, unknown>[]): string {
  if (!rows.length) return `-- ${table}: 0 rows\n`;
  const cols = Object.keys(rows[0]);
  const lines = rows.map((row) => `(${cols.map((c) => sqlLiteral(row[c])).join(', ')})`);
  return `INSERT INTO public.${table} (${cols.map((c) => `"${c}"`).join(', ')}) VALUES\n${lines.join(',\n')};\n`;
}

async function dumpTableSql(env: DumpEnv, table: string): Promise<{ sql: string; rows: number; truncated?: boolean; error?: string }> {
  const chunks: string[] = [`-- table ${table}\n`];
  let rows = 0;
  let truncated = false;
  for (let page = 0; page < MAX_TABLE_PAGES; page++) {
    if (rows >= MAX_ROWS_PER_TABLE) {
      truncated = true;
      break;
    }
    const offset = page * PAGE_SIZE;
    const result = await fetchTablePage(env, table, offset);
    if (!result.ok) return { sql: '', rows: 0, error: result.error };
    if (!result.rows.length) break;
    const remaining = MAX_ROWS_PER_TABLE - rows;
    const slice = result.rows.slice(0, remaining);
    chunks.push(rowsToInsertSql(table, slice));
    rows += slice.length;
    if (result.rows.length < PAGE_SIZE) break;
    if (slice.length < result.rows.length) {
      truncated = true;
      break;
    }
  }
  if (truncated) chunks.unshift(`-- TRUNCATED ${table} at ${rows} rows (PITR holds the full table)\n`);
  return { sql: chunks.join('\n'), rows, truncated };
}

async function dumpSchemaSql(env: DumpEnv): Promise<string> {
  const query = `
select
  'CREATE TABLE IF NOT EXISTS ' || quote_ident(n.nspname) || '.' || quote_ident(c.relname) || ' (' ||
  coalesce((
    select string_agg(
      quote_ident(a.attname) || ' ' || pg_catalog.format_type(a.atttypid, a.atttypmod)
      || case when a.attnotnull then ' NOT NULL' else '' end, ', ' order by a.attnum
    )
    from pg_attribute a
    where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  ), '') || ');' as ddl
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where c.relkind = 'r'
  and n.nspname in ('public', 'auth', 'storage')
order by n.nspname, c.relname;
`;
  const result = await managementSql<{ ddl: string }[]>(env, query);
  if (!result.ok) {
    return `-- schema dump unavailable: ${result.error}\n-- Use Supabase Dashboard PITR for full schema disaster recovery.\n`;
  }
  const lines = [
    '-- HIMMIH logical schema snapshot (public/auth/storage base tables)',
    '-- Generated for portable critical restores; full DR = Supabase PITR.',
    '',
  ];
  for (const row of result.data) {
    if (row?.ddl) lines.push(row.ddl);
  }
  return `${lines.join('\n')}\n`;
}

async function listPublicTables(env: DumpEnv): Promise<string[]> {
  const result = await managementSql<{ relname: string }[]>(
    env,
    `select c.relname
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
      order by 1`,
  );
  if (!result.ok) return [...CRITICAL_TABLES];
  return result.data.map((r) => r.relname).filter(Boolean);
}

export interface BackupArtifacts {
  files: PutResult[];
  tablesCount: number;
  totalBytes: number;
  day: string;
  kind: 'daily' | 'weekly' | 'manual';
  skippedWeekly?: boolean;
  skipReason?: string;
}

export async function runCriticalBackup(
  env: DumpEnv,
  kind: 'daily' | 'weekly' | 'manual',
): Promise<BackupArtifacts> {
  const day = utcDate();
  const files: PutResult[] = [];
  let tablesCount = 0;
  let totalBytes = 0;

  const schema = await dumpSchemaSql(env);
  const schemaPut = await putEncryptedObject(
    env.BACKUPS,
    `supabase/daily/${day}/schema.sql.enc`,
    schema,
    env.BACKUP_ENCRYPTION_KEY,
  );
  files.push(schemaPut);
  totalBytes += schemaPut.sizeBytes;

  const dataParts: string[] = [`-- critical data ${day}\nBEGIN;\n`];
  for (const table of CRITICAL_TABLES) {
    const dumped = await dumpTableSql(env, table);
    if (dumped.error) throw new Error(dumped.error);
    dataParts.push(dumped.sql);
    tablesCount += 1;
  }
  dataParts.push('COMMIT;\n');
  const dataPut = await putEncryptedObject(
    env.BACKUPS,
    `supabase/daily/${day}/data-critical.sql.enc`,
    dataParts.join('\n'),
    env.BACKUP_ENCRYPTION_KEY,
  );
  files.push(dataPut);
  totalBytes += dataPut.sizeBytes;

  // Config dump (env names only + settings rows + wrangler file names).
  const settings: Record<string, unknown> = {};
  for (const table of SETTINGS_TABLES) {
    const dumped = await dumpTableSql(env, table);
    settings[table] = dumped.error ? { error: dumped.error } : { rows: dumped.rows };
  }
  const configDoc = JSON.stringify(
    {
      day,
      envVarNames: BACKUP_ENV_VAR_NAMES,
      wranglerConfigs: [
        'wrangler.backup.jsonc',
        'wrangler.worker.jsonc',
        'wrangler.console.jsonc',
        'wrangler.ai.jsonc',
        'wrangler.social.jsonc',
      ],
      settings,
    },
    null,
    2,
  );
  const configPut = await putEncryptedObject(
    env.BACKUPS,
    `supabase/daily/${day}/config.json.enc`,
    configDoc,
    env.BACKUP_ENCRYPTION_KEY,
  );
  files.push(configPut);
  totalBytes += configPut.sizeBytes;

  // R2 media manifest (counts/sizes by domain prefix on MEDIA is out of band —
  // here we record backup-bucket usage by logical prefix).
  const prefixes = ['supabase/', 'r2-manifest/', 'logs/', 'social/', 'business/', 'ads/', 'panfilo/', 'community/'];
  const manifest: Record<string, { bytes: number }> = {};
  for (const prefix of prefixes) {
    manifest[prefix] = { bytes: await sumPrefixBytes(env.BACKUPS, prefix) };
  }
  // Domain-oriented placeholders for the media bucket (documented; not readable here).
  for (const domain of ['social/', 'business/', 'ads/', 'panfilo/', 'community/']) {
    if (!manifest[domain]) manifest[domain] = { bytes: 0 };
  }
  const manifestPut = await putEncryptedObject(
    env.BACKUPS,
    `r2-manifest/${day}/manifest.json.enc`,
    JSON.stringify({ day, kind, files: files.map((f) => ({ key: f.key, sizeBytes: f.sizeBytes, checksum: f.checksum })), prefixes: manifest }, null, 2),
    env.BACKUP_ENCRYPTION_KEY,
  );
  files.push(manifestPut);
  totalBytes += manifestPut.sizeBytes;

  const logPut = await putEncryptedObject(
    env.BACKUPS,
    `logs/${day}/backup.log.enc`,
    JSON.stringify({ day, kind, tablesCount, files: files.map((f) => f.key), at: new Date().toISOString() }, null, 2),
    env.BACKUP_ENCRYPTION_KEY,
  );
  files.push(logPut);
  totalBytes += logPut.sizeBytes;

  if (kind === 'weekly') {
    const used = await sumPrefixBytes(env.BACKUPS, '');
    if (used > 100 * 1024 * 1024 * 1024) {
      return {
        files,
        tablesCount,
        totalBytes,
        day,
        kind,
        skippedWeekly: true,
        skipReason: `backup store ${used} bytes exceeds 100GiB — weekly full skipped; daily critical kept`,
      };
    }
    const week = isoWeek();
    const allTables = await listPublicTables(env);
    const weeklyParts: string[] = [`-- weekly full ${week}\n`];
    let weeklyTables = 0;
    for (const table of allTables) {
      if (WEEKLY_EXCLUDE_TABLES.has(table)) {
        weeklyParts.push(`-- skipped event table ${table}\n`);
        continue;
      }
      if (table.includes('_backup_') || table.includes('_rollback_')) continue;
      const dumped = await dumpTableSql(env, table);
      if (dumped.error) {
        weeklyParts.push(`-- ERROR ${table}: ${dumped.error}\n`);
        continue;
      }
      weeklyParts.push(dumped.sql);
      weeklyTables += 1;
      tablesCount += 1;
    }
    const weeklyPut = await putEncryptedObject(
      env.BACKUPS,
      `supabase/weekly/${week}/full.dump.enc`,
      weeklyParts.join('\n'),
      env.BACKUP_ENCRYPTION_KEY,
    );
    files.push(weeklyPut);
    totalBytes += weeklyPut.sizeBytes;
    void weeklyTables;
  }

  return { files, tablesCount, totalBytes, day, kind };
}
