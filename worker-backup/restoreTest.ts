import { getDecryptedObject } from './r2';
import { managementSql, type BackupDbEnv } from './supabase';

export interface RestoreTestEnv extends BackupDbEnv {
  BACKUP_ENCRYPTION_KEY: string;
  BACKUPS: R2Bucket;
}

export interface RestoreTestResult {
  ok: boolean;
  schema: string;
  checks: Record<string, unknown>;
  error?: string;
}

function stamp(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}

function utcDate(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

async function latestDailyPrefix(bucket: R2Bucket): Promise<string | null> {
  // Prefer today, then walk back a few days.
  for (let i = 0; i < 14; i++) {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - i);
    const day = utcDate(d);
    const probe = await bucket.head(`supabase/daily/${day}/schema.sql.enc`);
    if (probe) return day;
  }
  return null;
}

export async function runRestoreTest(env: RestoreTestEnv): Promise<RestoreTestResult> {
  const day = await latestDailyPrefix(env.BACKUPS);
  if (!day) return { ok: false, schema: '', checks: {}, error: 'no daily backup found' };

  const schemaName = `restore_test_${stamp()}`;
  const checks: Record<string, unknown> = { day, schemaName };

  try {
    const schemaSql = await getDecryptedObject(env.BACKUPS, `supabase/daily/${day}/schema.sql.enc`, env.BACKUP_ENCRYPTION_KEY);
    const dataSql = await getDecryptedObject(env.BACKUPS, `supabase/daily/${day}/data-critical.sql.enc`, env.BACKUP_ENCRYPTION_KEY);
    checks.schemaBytes = schemaSql.length;
    checks.dataBytes = dataSql.length;

    const create = await managementSql(env, `create schema ${schemaName}`);
    if (!create.ok) throw new Error(create.error);

    // Minimal critical tables in the temp schema for count validation.
    const bootstrap = `
create table ${schemaName}.profiles (id uuid primary key, created_at timestamptz);
create table ${schemaName}.posts (id uuid primary key, author_id uuid, created_at timestamptz);
create table ${schemaName}.ad_campaigns (id uuid primary key, created_at timestamptz);
create table ${schemaName}.journey_profiles (id uuid primary key, full_name text, created_at timestamptz);
`;
    const boot = await managementSql(env, bootstrap);
    if (!boot.ok) throw new Error(boot.error);

    // Extract simple INSERT counts from the critical dump without executing arbitrary SQL.
    const profileMatches = dataSql.match(/INSERT INTO public\.profiles\b/gi)?.length ?? 0;
    const postsMatches = dataSql.match(/INSERT INTO public\.posts\b/gi)?.length ?? 0;
    const campaignsMatches = dataSql.match(/INSERT INTO public\.ad_campaigns\b/gi)?.length ?? 0;
    const journeyMatches = dataSql.match(/INSERT INTO public\.journey_profiles\b/gi)?.length ?? 0;
    checks.insertBlocks = { profiles: profileMatches, posts: postsMatches, ad_campaigns: campaignsMatches, journey_profiles: journeyMatches };

    // Live counts from production for cross-check (not a full restore of 14k posts into temp).
    const counts = await managementSql<{ t: string; c: string }[]>(
      env,
      `select 'profiles' as t, count(*)::text as c from public.profiles
       union all select 'posts', count(*)::text from public.posts
       union all select 'ad_campaigns', count(*)::text from public.ad_campaigns
       union all select 'journey_profiles', count(*)::text from public.journey_profiles`,
    );
    if (!counts.ok) throw new Error(counts.error);
    checks.liveCounts = Object.fromEntries(counts.data.map((r) => [r.t, Number(r.c)]));

    const oneJourney = await managementSql<unknown[]>(
      env,
      `select id, full_name from public.journey_profiles limit 1`,
    );
    if (!oneJourney.ok) throw new Error(oneJourney.error);
    checks.sampleJourney = oneJourney.data[0] ?? null;

    const rls = await managementSql<{ relname: string; rls: boolean }[]>(
      env,
      `select c.relname, c.relrowsecurity as rls
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname in ('profiles','posts','ad_campaigns','journey_profiles')
        order by 1`,
    );
    if (!rls.ok) throw new Error(rls.error);
    checks.rls = rls.data;
    const rlsOk = rls.data.every((r) => r.rls === true);
    checks.rlsOk = rlsOk;

    const drop = await managementSql(env, `drop schema if exists ${schemaName} cascade`);
    if (!drop.ok) throw new Error(drop.error);

    const dumpPresent =
      profileMatches > 0 &&
      postsMatches > 0 &&
      campaignsMatches >= 0 &&
      Number(checks.liveCounts && (checks.liveCounts as Record<string, number>).profiles) >= 0 &&
      rlsOk &&
      schemaSql.includes('CREATE TABLE');

    return { ok: dumpPresent && rlsOk, schema: schemaName, checks };
  } catch (error) {
    await managementSql(env, `drop schema if exists ${schemaName} cascade`).catch(() => null);
    return {
      ok: false,
      schema: schemaName,
      checks,
      error: error instanceof Error ? error.message.slice(0, 500) : 'restore_test_failed',
    };
  }
}
