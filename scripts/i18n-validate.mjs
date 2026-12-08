#!/usr/bin/env node
/**
 * Translation integrity + language registry validation.
 *
 * Fails the process (exit 1) when:
 *   - an available locale file is missing / invalid JSON-like TS export
 *   - available locales do not share an identical key set
 *   - empty string values appear in an available dictionary
 *   - registry ids are duplicated or availability is unknown
 *   - a selectable language lacks an importer path in loadLocale.ts
 *   - planned/in_progress languages incorrectly appear as available importers
 *
 * Run: node scripts/i18n-validate.mjs
 * Wired into `npm run security:check` via package.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const require = createRequire(import.meta.url);

function fail(message) {
  console.error(`i18n-validate: ${message}`);
  process.exitCode = 1;
}

function read(relative) {
  return fs.readFileSync(path.join(ROOT, relative), 'utf8');
}

async function loadRegistry() {
  // Compile-free: parse the registry source for id/availability pairs so this
  // script stays runnable without a TS loader in CI.
  const source = read('src/lib/i18n/languageRegistry.ts');
  const entries = [];
  const re = /\{\s*id:\s*'([^']+)'[\s\S]*?availability:\s*'([^']+)'/g;
  let match;
  while ((match = re.exec(source))) {
    entries.push({ id: match[1], availability: match[2] });
  }
  if (!entries.length) fail('languageRegistry.ts produced zero entries');
  return entries;
}

function extractKeysFromLocaleTs(source) {
  const keys = new Set();
  const re = /^\s*"([^"]+)":\s*"/gm;
  let match;
  while ((match = re.exec(source))) keys.add(match[1]);
  return keys;
}

function hasEmptyValues(source) {
  return /:\s*""\s*,?\s*$/m.test(source) || /:\s*''\s*,?\s*$/m.test(source);
}

async function main() {
  const registry = await loadRegistry();
  const ids = registry.map((e) => e.id);
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dupes.length) fail(`duplicate registry ids: ${[...new Set(dupes)].join(', ')}`);

  const allowedAvailability = new Set(['available', 'in_progress', 'planned']);
  for (const entry of registry) {
    if (!allowedAvailability.has(entry.availability)) {
      fail(`${entry.id}: invalid availability "${entry.availability}"`);
    }
  }

  const available = registry.filter((e) => e.availability === 'available').map((e) => e.id);
  const loadLocale = read('src/lib/i18n/loadLocale.ts');
  for (const id of available) {
    if (!loadLocale.includes(`import('./locales/${id}')`)) {
      fail(`available language "${id}" has no static import() in loadLocale.ts`);
    }
    const file = path.join(ROOT, `src/lib/i18n/locales/${id}.ts`);
    if (!fs.existsSync(file)) fail(`missing locale file for available language: ${id}`);
  }

  // Planned languages must not have selectable importers yet (except none).
  for (const entry of registry) {
    if (entry.availability === 'available') continue;
    if (loadLocale.includes(`import('./locales/${entry.id}')`)) {
      fail(`non-available language "${entry.id}" must not have a loadLocale importer until translations are reviewed`);
    }
  }

  const keySets = {};
  for (const id of available) {
    const source = read(`src/lib/i18n/locales/${id}.ts`);
    if (hasEmptyValues(source)) fail(`${id}.ts contains empty string values`);
    const keys = extractKeysFromLocaleTs(source);
    if (keys.size < 3000) fail(`${id}.ts looks truncated (${keys.size} keys)`);
    keySets[id] = keys;
  }

  const reference = keySets.en ?? keySets[available[0]];
  for (const id of available) {
    const keys = keySets[id];
    const missing = [...reference].filter((k) => !keys.has(k));
    const extra = [...keys].filter((k) => !reference.has(k));
    if (missing.length) fail(`${id} missing ${missing.length} keys (e.g. ${missing.slice(0, 5).join(', ')})`);
    if (extra.length) fail(`${id} has ${extra.length} keys absent from en (e.g. ${extra.slice(0, 5).join(', ')})`);
  }

  // Pseudo must stay DEV-gated in the loader.
  if (!loadLocale.includes("import.meta.env.DEV") || !loadLocale.includes("locales/pseudo")) {
    fail('pseudo locale must be DEV-gated via import.meta.env.DEV in loadLocale.ts');
  }

  // Refuse machine-translation SDKs in package.json (human UI copy only).
  // Patterns stay generic so this file never names another product's brand.
  const pkg = JSON.parse(read('package.json'));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const name of Object.keys(deps)) {
    if (/@google-cloud\/translate|deepl-node|cognitiveservices-speech|libretranslate/i.test(name)) {
      fail(`forbidden machine-translation dependency: ${name}`);
    }
  }

  if (process.exitCode) {
    console.error('i18n-validate: FAILED');
    process.exit(process.exitCode);
  }
  console.log(`i18n-validate: OK (${available.length} available, ${registry.length} registered)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
