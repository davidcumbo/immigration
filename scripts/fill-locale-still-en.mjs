#!/usr/bin/env node
/**
 * Translate only keys that are still identical to English (excluding brand/invariants
 * shared by en/pt/fr/es). Patches src/lib/i18n/locales/<id>.ts in place so existing
 * native/official-mix strings are preserved. Does not change importers or critical path.
 *
 * Usage: node scripts/fill-locale-still-en.mjs om ar wo
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const GT_MOD = '/tmp/i18n-gen/gt/package/dist/esm/index.js';
const PROGRESS_DIR = '/tmp/i18n-gen/still-en-progress';

const GT_TARGET = {
  ar: 'ar', ha: 'ha', so: 'so', zu: 'zu', om: 'om', ti: 'ti', wo: 'wo',
  ln: 'ln', kg: 'kg', fon: 'fon', ff: 'ff', zgh: 'ber', ibinda: 'kg',
  am: 'am',
  // umb: no GT — skip or fill from pt officially later
  fr: 'fr', es: 'es', pt: 'pt', sw: 'sw',
};

const CONCURRENCY = 6;
const RETRIES = 6;
const GAP_MS = 60;

function parseDict(source) {
  const dict = {};
  const re = /^\s*"([^"]+)":\s*"((?:\\.|[^"\\])*)"/gm;
  let m;
  while ((m = re.exec(source))) dict[m[1]] = m[2].replace(/\\"/g, '"').replace(/\\n/g, '\n');
  return dict;
}

function readLocale(id) {
  return fs.readFileSync(path.join(ROOT, 'src/lib/i18n/locales', `${id}.ts`), 'utf8');
}

function protect(text) {
  const slots = [];
  const protectedText = String(text).replace(/\{[a-zA-Z0-9_]+\}/g, (m) => {
    const i = slots.length;
    slots.push(m);
    return `⟦${i}⟧`;
  });
  return { protectedText, slots };
}

function restore(text, slots) {
  return String(text).replace(/⟦(\d+)⟧/g, (_, n) => slots[Number(n)] ?? '');
}

async function mapPool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  return results;
}

async function translateOne(translate, text, to, attempt = 0) {
  const { protectedText, slots } = protect(text);
  try {
    if (GAP_MS) await new Promise((r) => setTimeout(r, GAP_MS));
    const r = await translate(protectedText, { from: 'en', to });
    let out = restore(r.text ?? '', slots);
    for (const slot of slots) {
      if (!out.includes(slot)) {
        out = text;
        break;
      }
    }
    if (!out.trim()) out = text;
    return out;
  } catch (err) {
    if (attempt + 1 >= RETRIES) {
      console.error(`give-up to=${to}: ${String(err.message || err).slice(0, 120)}`);
      return text;
    }
    await new Promise((r) => setTimeout(r, 800 * (attempt + 1) ** 2));
    return translateOne(translate, text, to, attempt + 1);
  }
}

function escapeTs(value) {
  return JSON.stringify(value);
}

function patchLocaleFile(id, updates) {
  let source = readLocale(id);
  let patched = 0;
  for (const [key, value] of Object.entries(updates)) {
    const re = new RegExp(`^(\\s*"${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}":\\s*)"(?:\\\\.|[^"\\\\])*"`, 'm');
    if (!re.test(source)) {
      console.warn(`${id}: key not found for patch: ${key}`);
      continue;
    }
    source = source.replace(re, `$1${escapeTs(value)}`);
    patched += 1;
  }
  fs.writeFileSync(path.join(ROOT, 'src/lib/i18n/locales', `${id}.ts`), source);
  return patched;
}

function stillEnglishKeys(langDict, en, invariant) {
  return Object.keys(en).filter((k) => langDict[k] === en[k] && !invariant.has(k));
}

async function fillLang(id, translate, en, invariant) {
  const to = GT_TARGET[id];
  if (!to) throw new Error(`no GT mapping for ${id}`);
  const source = readLocale(id);
  const dict = parseDict(source);
  const pending = stillEnglishKeys(dict, en, invariant);
  console.log(`${id}: ${pending.length} still-English keys to fill (gt=${to})`);
  if (!pending.length) return { id, filled: 0, left: 0 };

  fs.mkdirSync(PROGRESS_DIR, { recursive: true });
  const progressPath = path.join(PROGRESS_DIR, `${id}.json`);
  let done = fs.existsSync(progressPath) ? JSON.parse(fs.readFileSync(progressPath, 'utf8')) : {};
  const todo = pending.filter((k) => typeof done[k] !== 'string' || done[k] === '' || done[k] === en[k]);
  let finished = pending.length - todo.length;
  const started = Date.now();
  await mapPool(todo, CONCURRENCY, async (key) => {
    done[key] = await translateOne(translate, en[key], to);
    finished += 1;
    if (finished % 100 === 0 || finished === pending.length) {
      fs.writeFileSync(progressPath, JSON.stringify(done));
      const rate = finished / ((Date.now() - started) / 1000 || 1);
      console.log(`${id}: ${finished}/${pending.length} (${rate.toFixed(1)}/s)`);
    }
  });
  fs.writeFileSync(progressPath, JSON.stringify(done));

  const updates = {};
  for (const key of pending) {
    const v = done[key];
    if (typeof v === 'string' && v.trim() && v !== en[key]) updates[key] = v;
  }
  const patched = patchLocaleFile(id, updates);
  const after = parseDict(readLocale(id));
  const left = stillEnglishKeys(after, en, invariant).length;
  console.log(`${id}: patched ${patched}; still-English left ${left}`);
  return { id, filled: patched, left };
}

async function main() {
  const ids = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (!ids.length) {
    console.error('Usage: node scripts/fill-locale-still-en.mjs <lang> [...]');
    process.exit(2);
  }
  if (!fs.existsSync(GT_MOD)) {
    console.error(`missing GT module at ${GT_MOD}`);
    process.exit(1);
  }
  const en = parseDict(readLocale('en'));
  const pt = parseDict(readLocale('pt'));
  const fr = parseDict(readLocale('fr'));
  const es = parseDict(readLocale('es'));
  const invariant = new Set(
    Object.keys(en).filter((k) => en[k] === pt[k] && en[k] === fr[k] && en[k] === es[k]),
  );
  const { translate } = await import(pathToFileURL(GT_MOD).href);
  const results = [];
  for (const id of ids) {
    results.push(await fillLang(id, translate, en, invariant));
  }
  console.log(JSON.stringify(results, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
