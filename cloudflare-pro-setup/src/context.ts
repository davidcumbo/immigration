/**
 * What every step receives (the zone, a client, the run mode, the backup), how a step reports
 * back, and how a step file runs on its own (`npm run waf`, `npm run cache`, ...).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cloudflare, CloudflareError } from './api.ts';
import { ACCOUNT_ID, MODE, PROJECT_DIR, TOKEN, TOKEN_SOURCE, ZONE_NAME } from './config.ts';
import { color, log } from './log.ts';
import type { Rule } from './rules.ts';

export interface Zone {
  id: string;
  name: string;
  plan: string;
  accountId: string;
}

export interface Context {
  mode: 'plan' | 'apply';
  cf: Cloudflare;
  zone: Zone;
  backup: Backup;
}

/**
 * unchanged — the zone already matches;  planned — changes found, nothing written (plan run);
 * applied — written and read back;  blocked — the token lacks a permission;
 * skipped — deliberately not done (a safety interlock);  failed — an error.
 */
export type Status = 'unchanged' | 'planned' | 'applied' | 'blocked' | 'skipped' | 'failed';

export interface Outcome {
  status: Status;
  summary: string;
}

export interface Step {
  id: string;
  title: string;
  run(ctx: Context): Promise<Outcome>;
}

export interface Report extends Outcome {
  id: string;
  title: string;
}

// --- Backup -----------------------------------------------------------------------------------

export type BackupEntry =
  | { kind: 'setting'; id: string; before: unknown; after: unknown }
  | { kind: 'ruleset'; phase: string; rulesetId: string | null; before: Rule[] }
  | { kind: 'bot_management'; before: Record<string, unknown>; after: Record<string, unknown> }
  | { kind: 'leaked_credentials'; before: boolean; after: boolean };

export interface BackupFile {
  zoneId: string;
  zoneName: string;
  startedAt: string;
  entries: BackupEntry[];
}

export const BACKUP_DIR = path.join(PROJECT_DIR, 'backups');

/**
 * Records the live value of everything just before it is overwritten, and flushes to disk after
 * every entry — so even a run that dies halfway leaves a complete record for `npm run rollback`.
 */
export class Backup {
  readonly file: string;
  readonly #data: BackupFile;

  constructor(zone: Zone) {
    const startedAt = new Date().toISOString();
    this.#data = { zoneId: zone.id, zoneName: zone.name, startedAt, entries: [] };
    this.file = path.join(BACKUP_DIR, `${startedAt.replace(/[:.]/g, '-')}.json`);
  }

  get size(): number {
    return this.#data.entries.length;
  }

  record(entry: BackupEntry): void {
    this.#data.entries.push(entry);
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    fs.writeFileSync(this.file, `${JSON.stringify(this.#data, null, 2)}\n`);
  }
}

// --- Context ----------------------------------------------------------------------------------

interface ZoneApi {
  id: string;
  name: string;
  status: string;
  plan?: { legacy_id?: string; name?: string };
  account?: { id?: string };
}

/** Looks the zone up by name and refuses to continue on any surprise: other account, plan, status. */
export async function createContext(): Promise<Context> {
  if (!TOKEN) {
    throw new Error('CLOUDFLARE_API_TOKEN is missing. Put it in cloudflare-pro-setup/.env (see .env.example).');
  }
  const cf = new Cloudflare(TOKEN, MODE !== 'apply');
  const zones = await cf.must<ZoneApi[]>('GET', `/zones?name=${encodeURIComponent(ZONE_NAME)}`, `Look up zone ${ZONE_NAME}`);
  const found = zones[0];
  if (!found) throw new Error(`Zone ${ZONE_NAME} is not visible to this token.`);
  if (found.account?.id !== ACCOUNT_ID) {
    throw new Error(`Zone ${ZONE_NAME} belongs to account ${found.account?.id ?? '?'}, not ${ACCOUNT_ID}. Refusing to touch it.`);
  }
  if (found.status !== 'active') throw new Error(`Zone ${ZONE_NAME} is "${found.status}", not active.`);
  const plan = found.plan?.legacy_id ?? found.plan?.name ?? 'unknown';
  if (!['pro', 'business', 'enterprise'].includes(plan)) {
    throw new Error(`Zone ${ZONE_NAME} is on the "${plan}" plan; these settings need Pro or above.`);
  }
  const zone: Zone = { id: found.id, name: found.name, plan, accountId: ACCOUNT_ID };

  log.title(`Cloudflare Pro setup — ${zone.name}`);
  console.log(`  zone     ${zone.id} (${plan} plan, account ${zone.accountId})`);
  console.log(`  token    from ${TOKEN_SOURCE}`);
  console.log(
    `  mode     ${MODE === 'apply' ? color.bold('APPLY — changes will be written') : 'PLAN — read-only; re-run with --apply to write'}`,
  );
  return { mode: MODE, cf, zone, backup: new Backup(zone) };
}

// --- Running steps ----------------------------------------------------------------------------

/** Runs one step; a failure is reported and never stops the steps after it. */
export async function runStep(ctx: Context, step: Step, label: string): Promise<Report> {
  log.step(label, step.title);
  try {
    const outcome = await step.run(ctx);
    return { id: step.id, title: step.title, ...outcome };
  } catch (error) {
    if (error instanceof CloudflareError && error.isPermission) {
      log.error(`The token cannot do this. Add "${error.neededPermission}" to it.`);
      log.detail(error.message);
      return { id: step.id, title: step.title, status: 'blocked', summary: `token needs ${error.neededPermission}` };
    }
    const message = error instanceof Error ? error.message : String(error);
    log.error(message);
    return { id: step.id, title: step.title, status: 'failed', summary: message };
  }
}

const STATUS_LABEL: Record<Status, [string, (text: string) => string]> = {
  unchanged: ['unchanged', color.green],
  planned: ['to change', color.cyan],
  applied: ['applied', color.green],
  blocked: ['blocked', color.red],
  skipped: ['skipped', color.cyan],
  failed: ['FAILED', color.red],
};

export function printSummary(ctx: Context, reports: Report[]): void {
  log.title('Summary');
  for (const r of reports) {
    const [label, paint] = STATUS_LABEL[r.status];
    console.log(`  ${paint(label.padEnd(10))} ${r.title}`);
    console.log(color.dim(`             ${r.summary}`));
  }
  if (ctx.mode === 'plan' && reports.some((r) => r.status === 'planned')) {
    console.log(`\n  Nothing was written. Review the changes above, then run: ${color.bold('npm run apply')}`);
  }
  if (ctx.backup.size > 0) console.log(`\n  Previous values saved to ${path.relative(process.cwd(), ctx.backup.file)}`);
}

/** Plan runs fail only on errors; apply runs also fail when a step could not be applied. */
export function exitCode(mode: Context['mode'], reports: Report[]): number {
  const bad: Status[] = mode === 'apply' ? ['failed', 'blocked', 'skipped'] : ['failed'];
  return reports.some((r) => bad.includes(r.status)) ? 1 : 0;
}

/** True when this module is the script Node was started with (so step files can run alone). */
export function isMain(moduleUrl: string): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  const self = fileURLToPath(moduleUrl);
  const started = path.resolve(entry);
  return process.platform === 'win32' ? self.toLowerCase() === started.toLowerCase() : self === started;
}

export async function runStandalone(step: Step): Promise<void> {
  try {
    const ctx = await createContext();
    const report = await runStep(ctx, step, step.id);
    printSummary(ctx, [report]);
    process.exitCode = exitCode(ctx.mode, [report]);
  } catch (error) {
    log.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
