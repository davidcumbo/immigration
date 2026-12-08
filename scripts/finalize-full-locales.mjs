#!/usr/bin/env node
/**
 * After all locale files exist under src/lib/i18n/locales/, wire registry +
 * loaders and strip coming-soon selector UX. Run from repo root.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const NEW = ['umb', 'kg', 'ln', 'ibinda', 'ha', 'fon', 'om', 'ti', 'so', 'zu', 'wo', 'ff', 'zgh', 'ar'];
const ALL = ['en', 'pt', 'fr', 'es', 'sw', ...NEW];

function fail(msg) {
  console.error(`finalize-full-locales: ${msg}`);
  process.exit(1);
}

function extractKeys(source) {
  const keys = new Set();
  const re = /^\s*"([^"]+)":\s*"/gm;
  let m;
  while ((m = re.exec(source))) keys.add(m[1]);
  return keys;
}

const enKeys = extractKeys(fs.readFileSync(path.join(ROOT, 'src/lib/i18n/locales/en.ts'), 'utf8'));
for (const id of NEW) {
  const file = path.join(ROOT, 'src/lib/i18n/locales', `${id}.ts`);
  if (!fs.existsSync(file)) fail(`missing ${id}.ts`);
  const keys = extractKeys(fs.readFileSync(file, 'utf8'));
  if (keys.size !== enKeys.size) fail(`${id}: ${keys.size} keys, en has ${enKeys.size}`);
  for (const k of enKeys) if (!keys.has(k)) fail(`${id}: missing key ${k}`);
  if (/:\s*""\s*,?\s*$/m.test(fs.readFileSync(file, 'utf8'))) fail(`${id}: empty values`);
}

// languageRegistry — mark all available, bump versions
let reg = fs.readFileSync(path.join(ROOT, 'src/lib/i18n/languageRegistry.ts'), 'utf8');
reg = reg.replace(/availability: 'planned'/g, "availability: 'available'");
reg = reg.replace(/version: '0'/g, "version: '1'");
reg = reg.replace(/version: '2'/g, "version: '3'");
fs.writeFileSync(path.join(ROOT, 'src/lib/i18n/languageRegistry.ts'), reg);

// language.ts union
const union = ALL.map((id) => `'${id}'`).join(' | ');
let lang = fs.readFileSync(path.join(ROOT, 'src/lib/i18n/language.ts'), 'utf8');
lang = lang.replace(
  /export type Language = '[^']+'(?:\s*\|\s*'[^']+')*;/,
  `export type Language = ${union};`,
);
fs.writeFileSync(path.join(ROOT, 'src/lib/i18n/language.ts'), lang);

// loadLocale importers
let load = fs.readFileSync(path.join(ROOT, 'src/lib/i18n/loadLocale.ts'), 'utf8');
const importerBlock = [
  'const importers: Record<Language, () => Promise<{ default: LocaleDictionary }>> = {',
  ...ALL.map((id) => `  ${id}: () => import('./locales/${id}'),`),
  '};',
].join('\n');
load = load.replace(
  /const importers: Record<Language, \(\) => Promise<\{ default: LocaleDictionary \}>> = \{[\s\S]*?\};/,
  importerBlock,
);
fs.writeFileSync(path.join(ROOT, 'src/lib/i18n/loadLocale.ts'), load);

console.log('finalize-full-locales: registry + loaders wired for', ALL.length, 'languages');
console.log('Next: remove coming-soon UX if still present; run node scripts/i18n-validate.mjs');
