/**
 * Undo this project. Plan by default; `npm run rollback -- --apply` executes.
 *
 *   1. Rules: removes every `[immi-pro]` rule from the custom, rate-limiting and managed phases.
 *      Every other rule stays, in its order — no backup is needed for that.
 *   2. Settings, bot configuration, leaked credentials detection: restores the value each had
 *      before this project FIRST changed it (oldest backup), but only while the live value is
 *      still the one this project LAST wrote (newest backup). A value someone changed since is
 *      reported and left alone.
 */
import fs from 'node:fs';
import path from 'node:path';
import { BOT_WRITABLE_FIELDS } from './07-bots.ts';
import {
  BACKUP_DIR,
  createContext,
  exitCode,
  printSummary,
  runStep,
  type BackupEntry,
  type BackupFile,
  type Context,
  type Outcome,
  type Report,
  type Status,
  type Step,
} from './context.ts';
import { log, show } from './log.ts';
import { isOurs, matches, stripServerFields } from './rules.ts';
import { getEntrypoint, reconcilePhase } from './rulesets.ts';

const PHASES = [
  ['http_request_firewall_custom', 'immitrip custom rules'],
  ['http_ratelimit', 'immitrip rate limiting'],
  ['http_request_firewall_managed', 'immitrip managed rules'],
] as const;

interface Change {
  key: string;
  before: unknown;
  after: unknown;
}

function loadBackups(zoneId: string): BackupEntry[] {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs
    .readdirSync(BACKUP_DIR)
    .filter((name) => name.endsWith('.json'))
    .sort() // file names are ISO timestamps: oldest first
    .map((name) => JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, name), 'utf8')) as BackupFile)
    .filter((file) => file.zoneId === zoneId)
    .flatMap((file) => file.entries);
}

/** Per key: the value before the first change, and the value written by the last one. */
function history(changes: Change[]): Map<string, { before: unknown; after: unknown }> {
  const result = new Map<string, { before: unknown; after: unknown }>();
  for (const change of changes) {
    const seen = result.get(change.key);
    result.set(change.key, { before: seen ? seen.before : change.before, after: change.after });
  }
  return result;
}

const removeOurRules: Step = {
  id: 'rules',
  title: 'Remove [immi-pro] rules (every other rule stays, in order)',
  async run(ctx) {
    const outcomes: Outcome[] = [];
    for (const [phase, name] of PHASES) {
      const existing = await getEntrypoint(ctx, phase);
      if (!existing?.rules?.some(isOurs)) {
        log.ok(`${phase}: none of ours`);
        continue;
      }
      log.info(phase);
      const kept = existing.rules.filter((r) => !isOurs(r)).map(stripServerFields);
      outcomes.push(await reconcilePhase(ctx, { phase, name, existing, final: kept }));
    }
    if (outcomes.length === 0) return { status: 'unchanged', summary: 'no [immi-pro] rules live' };
    return { status: strongest(outcomes.map((o) => o.status)), summary: outcomes.map((o) => o.summary).join('; ') };
  },
};

interface Restorer {
  id: string;
  title: string;
  changes(entries: BackupEntry[]): Change[];
  read(ctx: Context, keys: string[]): Promise<Record<string, unknown>>;
  write(ctx: Context, restore: Record<string, unknown>, live: Record<string, unknown>): Promise<void>;
}

function restoreStep(r: Restorer): Step {
  return {
    id: r.id,
    title: r.title,
    async run(ctx) {
      const past = history(r.changes(loadBackups(ctx.zone.id)));
      if (past.size === 0) return { status: 'unchanged', summary: 'nothing in the backups' };
      const live = await r.read(ctx, [...past.keys()]);
      const restore: Record<string, unknown> = {};
      for (const [key, { before, after }] of past) {
        if (matches(before, live[key])) log.ok(`${key} = ${show(before)} (already the original)`);
        else if (!matches(after, live[key])) log.warn(`${key} is ${show(live[key])}: changed since this project set it, left alone`);
        else {
          log.change(`${key}: ${show(live[key])} → ${show(before)}`);
          restore[key] = before;
        }
      }
      const keys = Object.keys(restore);
      if (keys.length === 0) return { status: 'unchanged', summary: 'nothing to restore' };
      if (ctx.mode === 'plan') return { status: 'planned', summary: `${keys.length} to restore: ${keys.join(', ')}` };
      await r.write(ctx, restore, live);
      return { status: 'applied', summary: `restored: ${keys.join(', ')}` };
    },
  };
}

const restoreSettings = restoreStep({
  id: 'settings',
  title: 'Restore zone settings',
  changes: (entries) => entries.flatMap((e) => (e.kind === 'setting' ? [{ key: e.id, before: e.before, after: e.after }] : [])),
  async read(ctx, keys) {
    const live: Record<string, unknown> = {};
    for (const id of keys) {
      live[id] = (await ctx.cf.must<{ value: unknown }>('GET', `/zones/${ctx.zone.id}/settings/${id}`, `Read ${id}`)).value;
    }
    return live;
  },
  async write(ctx, restore, live) {
    for (const [id, value] of Object.entries(restore)) {
      ctx.backup.record({ kind: 'setting', id, before: live[id], after: value });
      await ctx.cf.must('PATCH', `/zones/${ctx.zone.id}/settings/${id}`, `Restore ${id}`, { value });
      log.ok(`${id} → ${show(value)}`);
    }
  },
});

const restoreBots = restoreStep({
  id: 'bots',
  title: 'Restore the bot configuration',
  changes: (entries) =>
    entries.flatMap((e) =>
      e.kind === 'bot_management' ? Object.keys(e.after).map((key) => ({ key, before: e.before[key], after: e.after[key] })) : [],
    ),
  read: (ctx) => ctx.cf.must<Record<string, unknown>>('GET', `/zones/${ctx.zone.id}/bot_management`, 'Read the bot configuration'),
  async write(ctx, restore, live) {
    const body: Record<string, unknown> = {};
    for (const key of BOT_WRITABLE_FIELDS) if (key in live) body[key] = live[key];
    Object.assign(body, restore);
    const before = Object.fromEntries(Object.keys(restore).map((key) => [key, live[key]]));
    ctx.backup.record({ kind: 'bot_management', before, after: restore });
    await ctx.cf.must('PUT', `/zones/${ctx.zone.id}/bot_management`, 'Restore the bot configuration', body);
    log.ok('bot configuration restored');
  },
});

const restoreLeakedCredentials = restoreStep({
  id: 'leaked',
  title: 'Restore leaked credentials detection',
  changes: (entries) =>
    entries.flatMap((e) => (e.kind === 'leaked_credentials' ? [{ key: 'enabled', before: e.before, after: e.after }] : [])),
  read: (ctx) =>
    ctx.cf.must<Record<string, unknown>>('GET', `/zones/${ctx.zone.id}/leaked-credential-checks`, 'Read leaked credentials detection'),
  async write(ctx, restore, live) {
    const enabled = Boolean(restore.enabled);
    ctx.backup.record({ kind: 'leaked_credentials', before: Boolean(live.enabled), after: enabled });
    await ctx.cf.must('POST', `/zones/${ctx.zone.id}/leaked-credential-checks`, 'Restore leaked credentials detection', { enabled });
    log.ok(`leaked credentials detection → ${enabled ? 'on' : 'off'}`);
  },
});

function strongest(statuses: Status[]): Status {
  for (const s of ['failed', 'blocked', 'applied', 'planned'] as const) if (statuses.includes(s)) return s;
  return 'unchanged';
}

try {
  const ctx = await createContext();
  log.title('Rollback');
  const steps = [removeOurRules, restoreSettings, restoreBots, restoreLeakedCredentials];
  const reports: Report[] = [];
  for (const [index, step] of steps.entries()) reports.push(await runStep(ctx, step, `${index + 1}/${steps.length}`));
  printSummary(ctx, reports);
  process.exitCode = exitCode(ctx.mode, reports);
} catch (error) {
  log.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
