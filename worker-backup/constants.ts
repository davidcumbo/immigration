/** Critical tables always included in daily data dumps (Fase 1.3). */
export const CRITICAL_TABLES = [
  'profiles',
  'business_profiles',
  'organizations',
  'posts',
  'bookings',
  'services',
  'ad_accounts',
  'ad_campaigns',
  'ad_ledger_entries',
  'ad_payments',
  'talent_jobs',
  'community_groups',
  'journey_profiles',
] as const;

/** Settings tables included in the daily config dump. */
export const SETTINGS_TABLES = [
  'platform_settings',
  'ads_settings',
  'shorts_settings',
  'paths_settings',
  'recommendation_settings',
  'panfilo_mode_settings',
] as const;

/** Event-ish tables excluded from weekly full dumps (aggregates only / age filters). */
export const WEEKLY_EXCLUDE_PREFIXES = ['realtime.messages'] as const;

export const WEEKLY_EXCLUDE_TABLES = new Set([
  'short_view_events',
  'post_views',
  'ad_delivery_events',
]);

/** Env var NAMES recorded in the config dump (never values). */
export const BACKUP_ENV_VAR_NAMES = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_ACCESS_TOKEN',
  'BACKUP_ENCRYPTION_KEY',
  'SIGNING_SECRET',
  'BACKUP_ALERT_WEBHOOK_URL',
  'PROJECT_REF',
] as const;

export const SIGNED_URL_TTL_SECONDS = 10 * 60;
export const COST_ALERT_BYTES = 50 * 1024 * 1024 * 1024;
export const COST_STOP_WEEKLY_BYTES = 100 * 1024 * 1024 * 1024;
export const PAGE_SIZE = 500;
/** Soft cap per table inside one Worker invocation (subrequest + CPU budget). */
export const MAX_TABLE_PAGES = 20;
/** Hard row cap for oversized tables — full history remains on Supabase PITR. */
export const MAX_ROWS_PER_TABLE = 10_000;

export const PROJECT_REF_DEFAULT = 'aqntoiismiwfjnknjhyk';
