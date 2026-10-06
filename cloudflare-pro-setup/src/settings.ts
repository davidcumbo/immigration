/** Zone settings (`/zones/:id/settings/:name`): compare, then on --apply back up, write and verify. */
import type { Context, Outcome } from './context.ts';
import { log, show } from './log.ts';
import { matches } from './rules.ts';

interface Setting {
  id: string;
  value: unknown;
  editable?: boolean;
}

export async function ensureZoneSettings(ctx: Context, desired: Readonly<Record<string, unknown>>): Promise<Outcome> {
  const base = `/zones/${ctx.zone.id}/settings`;
  const pending: Array<{ id: string; from: unknown; to: unknown }> = [];

  for (const [id, to] of Object.entries(desired)) {
    const current = await ctx.cf.must<Setting>('GET', `${base}/${id}`, `Read setting ${id}`);
    if (matches(to, current.value)) {
      log.ok(`${id} = ${show(to)}`);
      continue;
    }
    if (current.editable === false) throw new Error(`${id} is not editable on this zone (live: ${show(current.value)}).`);
    log.change(`${id}: ${show(current.value)} → ${show(to)}`);
    pending.push({ id, from: current.value, to });
  }

  if (pending.length === 0) return { status: 'unchanged', summary: 'already as configured' };
  const names = pending.map((p) => p.id).join(', ');
  if (ctx.mode === 'plan') return { status: 'planned', summary: `${pending.length} to change: ${names}` };

  const failures: string[] = [];
  for (const p of pending) {
    try {
      ctx.backup.record({ kind: 'setting', id: p.id, before: p.from, after: p.to });
      const written = await ctx.cf.must<Setting>('PATCH', `${base}/${p.id}`, `Set ${p.id}`, { value: p.to });
      if (!matches(p.to, written.value)) throw new Error(`Cloudflare answered ${show(written.value)}`);
      log.ok(`${p.id} → ${show(p.to)} (verified)`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.error(`${p.id}: ${message}`);
      failures.push(p.id);
    }
  }
  if (failures.length > 0) throw new Error(`Could not set: ${failures.join(', ')} (the others were applied).`);
  return { status: 'applied', summary: `changed: ${names}` };
}
