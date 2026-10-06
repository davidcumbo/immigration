#!/usr/bin/env node
// Refuses to build or deploy from a node_modules that does not match package-lock.json.
//
// Why (2026-10-06): several worktrees link their node_modules to the main checkout's. That checkout
// still held DOMPurify 3.4.14 and maplibre-gl 6.2.0 after the lockfile moved to 3.4.16 / 6.4.1 for
// security advisories — a build from any of those worktrees would have shipped the old libraries and
// silently undone the fix in production. npm's own cache (node_modules/.package-lock.json) even
// claimed 6.4.1 was installed, so `npm install` would not have repaired it: only the files on disk
// tell the truth, and that is what this reads.
//
// A package that is MISSING is not reported here (the build fails on it by itself, and a CI job may
// install production packages only); a package installed at another version than the lockfile's is.
// Optional, platform-specific packages (another OS or CPU) are skipped.
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const lockPath = path.join(root, 'package-lock.json');
if (!fs.existsSync(lockPath)) {
  console.log('installed-deps-check: no package-lock.json, nothing to compare');
  process.exit(0);
}
const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
const drift = [];
let checked = 0;
for (const [key, entry] of Object.entries(lock.packages ?? {})) {
  if (!key.startsWith('node_modules/') || entry.link || entry.optional || entry.os || entry.cpu || !entry.version) continue;
  let installed;
  try {
    installed = JSON.parse(fs.readFileSync(path.join(root, key, 'package.json'), 'utf8')).version;
  } catch {
    continue;
  }
  checked += 1;
  if (installed !== entry.version) drift.push(`${key.slice('node_modules/'.length)}: lockfile ${entry.version}, installed ${installed}`);
}

if (drift.length) {
  console.error(`installed-deps-check: node_modules does not match package-lock.json (${drift.length} package${drift.length === 1 ? '' : 's'}):`);
  for (const line of drift.slice(0, 30)) console.error(`  - ${line}`);
  console.error('Run `npm ci` in this checkout (or in the one its node_modules links to) before building or deploying.');
  process.exit(1);
}
console.log(`installed-deps-check: ${checked} installed packages match package-lock.json`);
