#!/usr/bin/env node
/**
 * Patch src/lib/i18n/locales/<id>.ts from a JSON map of key → value.
 * Usage: node scripts/patch-locale-json.mjs om /path/to/batch.json
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const id = process.argv[2];
const jsonPath = process.argv[3];
if (!id || !jsonPath) {
  console.error('Usage: node scripts/patch-locale-json.mjs <lang> <json>');
  process.exit(2);
}
const updates = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
const file = path.join(ROOT, 'src/lib/i18n/locales', `${id}.ts`);
let source = fs.readFileSync(file, 'utf8');
let patched = 0;
for (const [key, value] of Object.entries(updates)) {
  if (typeof value !== 'string') continue;
  const re = new RegExp(`^(\\s*"${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}":\\s*)"(?:\\\\.|[^"\\\\])*"`, 'm');
  if (!re.test(source)) {
    console.warn(`missing key ${key}`);
    continue;
  }
  source = source.replace(re, `$1${JSON.stringify(value)}`);
  patched += 1;
}
fs.writeFileSync(file, source);
console.log(`${id}: patched ${patched}/${Object.keys(updates).length} from ${jsonPath}`);
