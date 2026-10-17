// The services & scheduling release's migrations, for the live suites that need the new shape (A37).
// While the release is not applied (no public.availability_rules), the two files are injected inside the
// suite's own rolled-back transaction, in version order, one EXECUTE each. Once applied, the injection is a no-op.
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const SCHEDULING_MIGRATIONS = [
  { name: '20261015160000_services_scheduling_v2.sql', tag: '$sched_m1$' },
  { name: '20261015165000_services_visibility_readers.sql', tag: '$sched_m2$' },
];

// The migration text is spliced by concatenation: a string replacement would expand its `$` patterns.
function migrationText({ name, tag }) {
  const text = readFileSync(resolve(REPO, 'supabase', 'migrations', name), 'utf8');
  if (/^\s*(begin|commit)\s*;/im.test(text)) {
    throw new Error(`${name} carries its own begin/commit; a suite would not roll it back.`);
  }
  if (text.includes(tag)) {
    throw new Error(`${name} contains ${tag}, the dollar quote the injection wraps it in.`);
  }
  return text;
}

// A DO block that runs both files when the availability tables are absent. It goes inside a transaction.
export function schedulingInjection() {
  const bodies = SCHEDULING_MIGRATIONS.map((m) => `execute ${m.tag}\n${migrationText(m)}\n${m.tag};`).join('\n');
  return `
do $sched_inject$
begin
  if to_regclass('public.availability_rules') is null then
${bodies}
  end if;
end $sched_inject$;`;
}
