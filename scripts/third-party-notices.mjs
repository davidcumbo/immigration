#!/usr/bin/env node
/**
 * The open-source notices the platform ships, published at /third-party.json by every site build: the
 * attribution the libraries' licences ask for. No screen reads it since the owner removed Settings ›
 * Sobre › Bibliotecas de código aberto (2026-11-06).
 *
 *   node scripts/third-party-notices.mjs dist
 *
 * Writes <outDir>/third-party.json from package.json's `dependencies` (what the builds carry;
 * devDependencies never reach a bundle) and each package's own package.json: name, the installed
 * version, the licence it declares, its homepage when it names one over https. Part of every site
 * build.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function licenseOf(meta) {
  if (typeof meta.license === 'string' && meta.license.trim()) return meta.license.trim();
  if (meta.license && typeof meta.license === 'object' && typeof meta.license.type === 'string') return meta.license.type;
  if (Array.isArray(meta.licenses) && meta.licenses.length > 0) {
    return meta.licenses.map((entry) => (typeof entry === 'string' ? entry : entry?.type)).filter(Boolean).join(' OR ') || 'See package';
  }
  return 'See package';
}

/** One notice per production dependency, in alphabetical order. */
export function collectNotices(root = REPO) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const names = Object.keys(manifest.dependencies ?? {}).sort((a, b) => a.localeCompare(b));
  return names.map((name) => {
    let meta = {};
    try {
      meta = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8'));
    } catch {
      /* not installed here: the manifest's range stands in for the version */
    }
    const version = typeof meta.version === 'string' ? meta.version : String(manifest.dependencies[name]);
    const notice = { name, version, license: licenseOf(meta) };
    if (typeof meta.homepage === 'string' && /^https:\/\/\S+$/.test(meta.homepage)) notice.homepage = meta.homepage;
    return notice;
  });
}

export function writeNotices(outDir, root = REPO) {
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, 'third-party.json');
  const packages = collectNotices(root);
  fs.writeFileSync(file, JSON.stringify({ generated: new Date().toISOString().slice(0, 10), packages }));
  return { file, count: packages.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = process.argv[2];
  if (!outDir) {
    console.error('Usage: node scripts/third-party-notices.mjs <outDir>');
    process.exit(2);
  }
  const { file, count } = writeNotices(path.resolve(outDir));
  console.log(`third-party-notices: ${count} packages → ${path.relative(process.cwd(), file)}`);
}
