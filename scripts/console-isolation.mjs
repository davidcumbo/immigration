#!/usr/bin/env node
/**
 * The staff console's isolation rules — one module, used by the security gate before every
 * deploy (scripts/security-gate.mjs), by the deploy scripts after every build, and by its tests
 * (scripts/console-isolation.test.mjs).
 *
 *   node scripts/console-isolation.mjs dist           # a public build: no console code, no console name
 *   node scripts/console-isolation.mjs dist-console   # the console build: no console name either
 *
 * What it guarantees:
 *   1. No public entry (immitrip.com, ads., business.) reaches a console, admin or employee module,
 *      and the console reaches none of the public shell, the Service Worker or the disk cache.
 *   2. The console's Worker refuses everything before Cloudflare Access is verified, runs first
 *      for every request, has no workers.dev or preview URL, and its configuration names no route.
 *   3. The console's hostname is in no file that could reach git or a public build: always, no
 *      unpublished single-label *.immitrip.com name outside tests; and wherever the secrets file
 *      is present (every machine that deploys), not even in tests, docs or build output.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseJsonc, stripJsonComments } from './jsonc.mjs';

export const PUBLIC_ENTRIES = ['src/main.tsx', 'src/ads/entry.tsx', 'src/business/entry.tsx'];
export const CONSOLE_ENTRY = 'src/console/entry.tsx';
export const CONSOLE_WORKER = 'worker/console/index.ts';
export const CONSOLE_WRANGLER = 'wrangler.console.jsonc';
/** Gitignored (".env*"). Written by scripts/console-setup.mjs; CONSOLE_SECRETS_FILE may point elsewhere. */
export const CONSOLE_SECRETS_FILE = '.env.console-secrets';

/** Modules only the console may load. A prefix ending in "/" covers a folder. */
export const CONSOLE_ONLY = [
  'src/console/',
  'src/pages/AdminPage.tsx',
  'src/pages/EmployeeDashboardPage.tsx',
  'src/components/console/',
  'src/components/AdminBusinessDetail.tsx',
  // The card payments' staff panel and the client of its /api/billing/admin/* routes (money-moving staff controls).
  'src/components/AdminCardPayments.tsx',
  'src/lib/paymentsAdminClient.ts',
  'src/components/AdminFinancialDashboard.tsx',
  'src/components/AdminLeadershipCountryDetail.tsx',
  'src/components/AdminLeadershipTab.tsx',
  'src/components/AdminMentoringVideoSwitch.tsx',
  'src/components/AdminOverview.tsx',
  'src/components/AdminLanguagesPanel.tsx',
  'src/components/AdminPostApprovals.tsx',
  'src/components/AdminSpecialistVerifications.tsx',
  'src/components/AdminUserDetail.tsx',
  'src/components/AdminWorkersPanel.tsx',
  'src/components/ShiftCard.tsx',
  'src/components/StaffHome.tsx',
  'src/components/WorkerActivityStats.tsx',
];

/** What the console must never load: the public shell, the Service Worker, the disk cache, telemetry, third parties. */
export const CONSOLE_FORBIDDEN = [
  'src/App.tsx',
  'src/main.tsx',
  'src/socialMain.tsx',
  'src/lib/serviceWorker.ts',
  'src/components/QueryProvider.tsx',
  'src/lib/performance/webVitals.ts',
  'src/lib/editorialFont.ts',
  'src/components/auth/TurnstileWidget.tsx',
];

/**
 * The zone's published single-label hostnames. Anything else outside a test could be the secret one.
 * `app` is the native app's WebView origin (capacitor.config.ts, worker/appCors.ts): a name the app
 * gives its own bundle, not a host on the internet — public by design, and never the console's.
 */
export const PUBLISHED_SUBDOMAINS = ['www', 'ads', 'business', 'db-edge', 'media', 'app'];

const SKIP_DIRECTORIES = new Set(['node_modules', '.git', 'dist', 'dist-console', '.wrangler', 'coverage', '.vite', 'build']);
const TEXT_FILE = /\.(?:[cm]?[jt]sx?|jsonc?|md|html?|css|sql|sh|ya?ml|toml|txt|example)$/i;
const TEST_FILE = /\.(?:test|spec)\.[^.]+$/;
const SINGLE_LABEL_HOST = /(?<![a-z0-9.-])([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.immitrip\.com(?![a-z0-9-])/gi;

const consoleOnly = (file) => CONSOLE_ONLY.some((prefix) => file === prefix || (prefix.endsWith('/') && file.startsWith(prefix)));

function readIfPresent(root, relative) {
  const file = path.join(root, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

// ── 1. Module graphs ──────────────────────────────────────────────────────────────────────

function specifiers(source) {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const found = [];
  for (const re of [/\bfrom\s*['"]([^'"]+)['"]/g, /\bimport\s*['"]([^'"]+)['"]/g, /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g]) {
    for (const match of code.matchAll(re)) found.push(match[1]);
  }
  return found;
}

function resolveLocal(root, fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec.split('?')[0]);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  throw new Error(`${path.relative(root, fromFile)} imports unresolvable ${spec}`);
}

/**
 * Every local module reachable from `entries` (static, side-effect and dynamic imports), as
 * root-relative POSIX paths, plus the bare packages they import. An unresolvable local import
 * throws, so a typo can never make a graph look smaller than it is.
 */
export function moduleGraph(root, entries) {
  const files = new Set();
  const packages = new Set();
  const queue = entries.map((entry) => path.join(root, entry));
  while (queue.length) {
    const file = queue.pop();
    if (files.has(file)) continue;
    files.add(file);
    if (!/\.(?:tsx?|mjs|js)$/.test(file)) continue;
    for (const spec of specifiers(fs.readFileSync(file, 'utf8'))) {
      if (spec.startsWith('.')) queue.push(resolveLocal(root, file, spec));
      else packages.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);
    }
  }
  return { files: [...files].map((file) => path.relative(root, file).split(path.sep).join('/')).sort(), packages };
}

function graphFailures(root) {
  const out = [];
  const publicGraph = moduleGraph(root, PUBLIC_ENTRIES.filter((entry) => fs.existsSync(path.join(root, entry))));
  for (const file of publicGraph.files.filter(consoleOnly)) {
    out.push(`${file}: reachable from a public entry — admin, employee and console code must load only in the staff console`);
  }
  if (!fs.existsSync(path.join(root, CONSOLE_ENTRY))) return [...out, `${CONSOLE_ENTRY}: missing`];
  const consoleGraph = moduleGraph(root, [CONSOLE_ENTRY]);
  for (const file of CONSOLE_FORBIDDEN.filter((forbidden) => consoleGraph.files.includes(forbidden))) {
    out.push(`${file}: reachable from the staff console — it must not load the public shell, the Service Worker, the disk cache, telemetry or a third party`);
  }
  if (consoleGraph.packages.has('@tanstack/react-query-persist-client')) {
    out.push(`${CONSOLE_ENTRY}: the staff console must not persist its query cache`);
  }
  return out;
}

// ── 2. Source invariants ──────────────────────────────────────────────────────────────────

/** TypeScript without its comments, so prose about a rule never satisfies (or breaks) the rule. */
function stripCodeComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

function sourceFailures(root) {
  const out = [];
  const wrangler = readIfPresent(root, CONSOLE_WRANGLER);
  if (wrangler === null) {
    out.push(`${CONSOLE_WRANGLER}: missing`);
  } else {
    let config;
    try {
      config = parseJsonc(wrangler);
    } catch (error) {
      out.push(`${CONSOLE_WRANGLER}: not valid JSONC (${error.message})`);
    }
    if (config) {
      if (config.main !== CONSOLE_WORKER) out.push(`${CONSOLE_WRANGLER}: main must be ${CONSOLE_WORKER}`);
      if (config.workers_dev !== false) out.push(`${CONSOLE_WRANGLER}: workers_dev must be false — a workers.dev URL is an address Access does not guard`);
      if (config.preview_urls !== false) out.push(`${CONSOLE_WRANGLER}: preview_urls must be false`);
      for (const key of ['routes', 'route']) {
        if (key in config) out.push(`${CONSOLE_WRANGLER}: "${key}" must not be in the file — the console's route is secret and passed at deploy time`);
      }
      if (/custom_domain|\.immitrip\.com|workers\.dev/i.test(stripJsonComments(wrangler))) {
        out.push(`${CONSOLE_WRANGLER}: names a host, a custom domain or workers.dev — the console's address never goes in git`);
      }
      if (config.assets?.run_worker_first !== true) out.push(`${CONSOLE_WRANGLER}: assets.run_worker_first must be true, so Access is verified before any byte is served`);
      if (config.assets?.not_found_handling !== 'none') out.push(`${CONSOLE_WRANGLER}: assets.not_found_handling must be "none"`);
    }
  }

  const worker = readIfPresent(root, CONSOLE_WORKER);
  if (worker === null) {
    out.push(`${CONSOLE_WORKER}: missing`);
  } else {
    const code = stripCodeComments(worker);
    const handler = code.slice(code.indexOf('export async function handleConsoleRequest'));
    const verify = handler.indexOf('verifyAccessJwt(');
    if (verify < 0) out.push(`${CONSOLE_WORKER}: handleConsoleRequest must verify the Cloudflare Access token`);
    for (const call of ['serveAsset(', 'forwardToApi(', 'consoleSignin(']) {
      const at = handler.indexOf(call);
      if (at >= 0 && verify >= 0 && at < verify) out.push(`${CONSOLE_WORKER}: ${call.slice(0, -1)} runs before the Access token is verified`);
    }
    if (!/url\.hostname !== env\.CONSOLE_HOST/.test(handler)) out.push(`${CONSOLE_WORKER}: must answer only on CONSOLE_HOST`);
    if (!code.includes('PUBLIC_ORIGIN')) out.push(`${CONSOLE_WORKER}: forwarded requests must be re-addressed to the public origin`);
  }

  const link = readIfPresent(root, 'worker/console/link.ts');
  if (link !== null && /SIGNING_SECRET/.test(stripCodeComments(link))) {
    out.push('worker/console/link.ts: the console link has its own secret (CONSOLE_LINK_SECRET), never SIGNING_SECRET');
  }

  const entry = readIfPresent(root, CONSOLE_ENTRY);
  if (entry !== null) {
    const code = stripCodeComments(entry);
    if (!code.includes('installTextInputSecurity();')) out.push(`${CONSOLE_ENTRY}: must call installTextInputSecurity()`);
    if (/registerServiceWorker|serviceWorker\.register/.test(code)) out.push(`${CONSOLE_ENTRY}: the staff console must not register a Service Worker`);
  }

  const publicConfig = readIfPresent(root, 'vite.config.ts');
  if (publicConfig !== null && /console\.html|src\/console/.test(publicConfig)) {
    out.push('vite.config.ts: the public build must not take the staff console as an input');
  }
  return out;
}

// ── 3. The hostname ───────────────────────────────────────────────────────────────────────

function* textFiles(root, relative = '') {
  const directory = path.join(root, relative);
  if (!fs.existsSync(directory)) return;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!SKIP_DIRECTORIES.has(entry.name)) yield* textFiles(root, child);
    } else if (TEXT_FILE.test(entry.name) && !/^\.env(?!\.example$)/.test(entry.name)) {
      yield child;
    }
  }
}

/** CONSOLE_HOST from the secrets file, or null when this machine has none. */
export function knownConsoleHost(root, env = process.env) {
  const file = env.CONSOLE_SECRETS_FILE || path.join(root, CONSOLE_SECRETS_FILE);
  if (!fs.existsSync(file)) return null;
  const match = /^\s*CONSOLE_HOST\s*=\s*"?([a-z0-9.-]+)"?\s*$/m.exec(fs.readFileSync(file, 'utf8'));
  return match ? match[1].toLowerCase() : null;
}

/** The secret's first label: what must appear nowhere, with or without the zone after it. */
const labelOf = (host) => host.split('.')[0];

/**
 * The files worth reading for `needles`. On a git checkout, `git grep` finds them in one fast
 * pass over every tracked and untracked, not-ignored text file — exactly the set that could reach
 * git. Anywhere else (the rule tests' fixture trees) every text file is a candidate.
 */
function candidateFiles(root, needles) {
  try {
    const top = execFileSync('git', ['-C', root, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (path.resolve(top).toLowerCase() !== path.resolve(root).toLowerCase()) throw new Error('not the repository root');
    const result = spawnSync('git', ['-C', root, 'grep', '-l', '-I', '-i', '-F', '--untracked', ...needles.flatMap((needle) => ['-e', needle])], {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    });
    if (result.status === 1) return [];
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.split('\n').map((line) => line.trim().replaceAll('\\', '/')).filter((file) => file && TEXT_FILE.test(file));
  } catch {
    return [...textFiles(root)];
  }
}

function hostnameFailures(root, consoleHost) {
  const out = [];
  const label = consoleHost ? labelOf(consoleHost) : null;
  for (const file of candidateFiles(root, label ? ['.immitrip.com', label] : ['.immitrip.com'])) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    if (label && text.toLowerCase().includes(label)) {
      out.push(`${file}: contains the staff console's secret hostname — remove it; the name lives only in Cloudflare and ${CONSOLE_SECRETS_FILE}`);
      continue;
    }
    if (TEST_FILE.test(file) || !/\.immitrip\.com/i.test(text)) continue;
    for (const match of text.matchAll(SINGLE_LABEL_HOST)) {
      const sub = match[1].toLowerCase();
      if (!PUBLISHED_SUBDOMAINS.includes(sub)) {
        out.push(`${file}: names ${sub}.immitrip.com, which is not a published hostname — if it is the staff console's, it must not be in the repository`);
      }
    }
  }
  return out;
}

/** Every repository rule, against the tree at `root`. Pure: returns messages, never exits. */
export function staffConsoleFailures(root, env = process.env) {
  return [...graphFailures(root), ...sourceFailures(root), ...hostnameFailures(root, knownConsoleHost(root, env))];
}

// ── Built output ──────────────────────────────────────────────────────────────────────────

/** Markers only the console's code contains. */
const CONSOLE_MARKERS = ['/api/console/identity', 'console-signin'];
const CONSOLE_CHUNKS = /^(?:AdminPage|EmployeeDashboardPage|ConsoleApp|ConsoleGate)-[\w-]+\.js$/;

/** Checks a build directory: `kind` "public" (dist) or "console" (dist-console). */
export function builtOutputFailures(directory, kind, consoleHost) {
  const out = [];
  if (!fs.existsSync(directory)) return [`${directory}: no build output to check`];
  const label = consoleHost ? labelOf(consoleHost) : null;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(file); continue; }
      const relative = path.relative(directory, file).split(path.sep).join('/');
      if (kind === 'public' && CONSOLE_CHUNKS.test(entry.name)) out.push(`${relative}: a console chunk in the public build`);
      if (!/\.(?:js|mjs|css|html|json|txt|map|webmanifest|xml)$/i.test(entry.name)) continue;
      const text = fs.readFileSync(file, 'utf8');
      if (label && text.toLowerCase().includes(label)) out.push(`${relative}: contains the staff console's secret hostname`);
      if (kind === 'public') {
        for (const marker of CONSOLE_MARKERS) if (text.includes(marker)) out.push(`${relative}: carries console code (${marker})`);
      }
    }
  };
  walk(directory);
  if (kind === 'console') {
    if (!fs.existsSync(path.join(directory, 'console.html'))) out.push(`${directory}: console.html missing`);
    for (const forbidden of ['sw.js', 'index.html', '_headers', '_routes.json', 'robots.txt']) {
      if (fs.existsSync(path.join(directory, forbidden))) out.push(`${directory}/${forbidden}: belongs to the public site, not the console build`);
    }
  }
  return out;
}

const IS_ENTRY_POINT = Boolean(process.argv[1]) && (() => {
  const script = path.resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === 'win32' ? script.toLowerCase() === self.toLowerCase() : script === self;
})();

if (IS_ENTRY_POINT) {
  const directory = process.argv[2];
  if (!directory) {
    console.error('usage: node scripts/console-isolation.mjs <dist | dist-console>');
    process.exit(2);
  }
  const kind = path.basename(directory) === 'dist-console' ? 'console' : 'public';
  const failures = builtOutputFailures(path.resolve(directory), kind, knownConsoleHost(process.cwd()));
  if (failures.length) {
    console.error(`Console isolation check failed for ${directory}:`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }
  console.log(`Console isolation check passed for ${directory} (${kind} build).`);
}
