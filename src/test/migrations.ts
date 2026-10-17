import fs from 'node:fs';
import path from 'node:path';
import { readSource } from './readSource';

/**
 * The text of the LAST migration that (re)defines a database object, from its CREATE line to
 * the terminator — what the live database holds, provided migrations are the source of truth.
 */
export function latestMigrationDefinition(create: RegExp, terminator: RegExp): string {
  const dir = path.join(process.cwd(), 'supabase', 'migrations');
  let latest = '';
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.sql')).sort()) {
    const source = readSource(path.join(dir, file));
    const start = source.search(create);
    if (start === -1) continue;
    const rest = source.slice(start);
    const end = rest.search(terminator);
    latest = end === -1 ? rest : rest.slice(0, end);
  }
  return latest;
}
