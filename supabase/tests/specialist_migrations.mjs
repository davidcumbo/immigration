// The specialist profile release's migrations (one person = one profile), for the live suites that
// need the new shape before the owner's go applies it. While specialist_register does not exist, the
// three files are injected inside the suite's own rolled-back transaction, in version order, one
// EXECUTE each. Once applied, the injection is a no-op. Modelled on scheduling_migrations.mjs.
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const SPECIALIST_MIGRATIONS = [
  { name: '20261023100000_specialist_profile_identity.sql', tag: '$spec_m1$' },
  { name: '20261023101000_specialist_follow_unification.sql', tag: '$spec_m2$' },
  { name: '20261023102000_specialist_public_profile.sql', tag: '$spec_m3$' },
];

// The migration text is spliced by concatenation: a string replacement would expand its `$` patterns.
function migrationText({ name, tag }) {
  const text = readFileSync(resolve(REPO, 'supabase', 'migrations', name), 'utf8');
  if (/^\s*(begin|commit)\s*;/im.test(text)) {
    throw new Error(`${name} carries its own begin/commit; a suite would not roll it back.`);
  }
  for (const quote of [tag, '$spec_inject$']) {
    if (text.includes(quote)) {
      throw new Error(`${name} contains ${quote}, a dollar quote the injection wraps it in.`);
    }
  }
  return text;
}

// A DO block that runs the three files when the register RPC is absent. It goes inside a transaction.
export function specialistInjection() {
  const bodies = SPECIALIST_MIGRATIONS.map((m) => `execute ${m.tag}\n${migrationText(m)}\n${m.tag};`).join('\n');
  return `
do $spec_inject$
begin
  if to_regprocedure('public.specialist_register(text[],uuid,uuid,text,text,text)') is null then
${bodies}
  end if;
end $spec_inject$;`;
}
