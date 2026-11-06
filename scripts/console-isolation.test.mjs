import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CONSOLE_ENTRY,
  CONSOLE_FORBIDDEN,
  CONSOLE_WORKER,
  CONSOLE_WRANGLER,
  builtOutputFailures,
  knownConsoleHost,
  moduleGraph,
  staffConsoleFailures,
} from './console-isolation.mjs';

/**
 * The staff console's isolation rules: the real tree passes, and every rule fails — for the right
 * reason, naming the right file — on a fixture that breaks it.
 */
const ROOT = process.cwd();
// These read every source file of the checkout: seconds on a quiet machine, more beside a parallel build.
const REAL_TREE_TIMEOUT_MS = 60_000;
const NO_SECRETS = { CONSOLE_SECRETS_FILE: path.join(os.tmpdir(), 'no-such-console-secrets') };
const temps = [];

function tree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'console-isolation-'));
  temps.push(root);
  for (const [relative, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
    fs.writeFileSync(path.join(root, relative), content);
  }
  return root;
}

afterEach(() => {
  while (temps.length) fs.rmSync(temps.pop(), { recursive: true, force: true });
});

const GOOD_WRANGLER = JSON.stringify({
  name: 'himmih-console',
  main: CONSOLE_WORKER,
  workers_dev: false,
  preview_urls: false,
  assets: { directory: './dist-console', binding: 'ASSETS', not_found_handling: 'none', run_worker_first: true },
});
const GOOD_WORKER = [
  "export const PUBLIC_ORIGIN = 'https://immitrip.com';",
  'async function serveAsset() {}',
  'export async function handleConsoleRequest(request, env) {',
  '  const url = new URL(request.url);',
  '  if (url.hostname !== env.CONSOLE_HOST) return null;',
  '  const identity = await verifyAccessJwt(token);',
  '  if (!identity) return null;',
  '  return serveAsset(request, url, env);',
  '}',
].join('\n');

function goodTree(overrides = {}) {
  return tree({
    'src/main.tsx': "import('./socialMain');",
    'src/socialMain.tsx': "import App from './App';",
    'src/App.tsx': 'export default function App() {}',
    'src/ads/entry.tsx': '',
    'src/business/entry.tsx': '',
    [CONSOLE_ENTRY]: "import { installTextInputSecurity } from '../lib/x';\ninstallTextInputSecurity();\nimport('../pages/AdminPage');",
    'src/lib/x.ts': 'export const installTextInputSecurity = () => {};',
    'src/pages/AdminPage.tsx': 'export const AdminPage = 1;',
    [CONSOLE_WRANGLER]: GOOD_WRANGLER,
    [CONSOLE_WORKER]: GOOD_WORKER,
    'worker/console/link.ts': 'export const secret = (env) => env.CONSOLE_LINK_SECRET;',
    'vite.config.ts': "input: { main: 'index.html' }",
    'docs/hosts.md': 'ads.immitrip.com, business.immitrip.com, www.immitrip.com, noreply@immitrip.com, *.immitrip.com',
    ...overrides,
  });
}

describe('the repository as it is', () => {
  it('passes every staff console rule', () => {
    expect(staffConsoleFailures(ROOT, NO_SECRETS)).toEqual([]);
  }, REAL_TREE_TIMEOUT_MS);

  it('really walks the graphs: the console carries the panels and the public entries carry the app', () => {
    expect(moduleGraph(ROOT, [CONSOLE_ENTRY]).files).toEqual(expect.arrayContaining(['src/pages/AdminPage.tsx', 'src/pages/EmployeeDashboardPage.tsx']));
    expect(moduleGraph(ROOT, ['src/main.tsx']).files).toContain('src/App.tsx');
    expect(CONSOLE_FORBIDDEN).toContain('src/lib/serviceWorker.ts');
  }, REAL_TREE_TIMEOUT_MS);
});

describe('every rule fails on the fixture that breaks it', () => {
  it('a fixture with nothing wrong passes', () => {
    expect(staffConsoleFailures(goodTree(), NO_SECRETS)).toEqual([]);
  });

  it('a public entry that reaches the admin page', () => {
    const root = goodTree({ 'src/App.tsx': "const AdminPage = () => import('./pages/AdminPage');" });
    expect(staffConsoleFailures(root, NO_SECRETS)).toEqual([expect.stringContaining('src/pages/AdminPage.tsx: reachable from a public entry')]);
  });

  it('a public entry that reaches the card payments staff panel or its client (money-moving staff controls)', () => {
    for (const module of ['src/components/AdminCardPayments.tsx', 'src/lib/paymentsAdminClient.ts']) {
      const specifier = `./${module.slice('src/'.length)}`;
      const root = goodTree({ 'src/App.tsx': `import '${specifier}';`, [module]: 'export const staffOnly = 1;' });
      expect(staffConsoleFailures(root, NO_SECRETS), module).toEqual([expect.stringContaining(`${module}: reachable from a public entry`)]);
    }
  });

  it('a console that loads the Service Worker or the public shell', () => {
    const root = goodTree({
      [CONSOLE_ENTRY]: "import { installTextInputSecurity } from '../lib/x';\ninstallTextInputSecurity();\nimport '../lib/serviceWorker';\nimport '../App';",
      'src/lib/serviceWorker.ts': '',
    });
    const failures = staffConsoleFailures(root, NO_SECRETS);
    expect(failures).toContainEqual(expect.stringContaining('src/lib/serviceWorker.ts: reachable from the staff console'));
    expect(failures).toContainEqual(expect.stringContaining('src/App.tsx: reachable from the staff console'));
  });

  it('a console Worker with a workers.dev URL, preview URLs, a route or a hostname in its config', () => {
    const config = JSON.parse(GOOD_WRANGLER);
    const cases = [
      [{ ...config, workers_dev: true }, 'workers_dev must be false'],
      [{ ...config, preview_urls: true }, 'preview_urls must be false'],
      [{ ...config, routes: [{ pattern: 'x/*' }] }, '"routes" must not be in the file'],
      [{ ...config, vars: { HOST: 'k3x9.immitrip.com' } }, 'names a host'],
      [{ ...config, assets: { ...config.assets, run_worker_first: false } }, 'run_worker_first must be true'],
      [{ ...config, assets: { ...config.assets, not_found_handling: 'single-page-application' } }, 'not_found_handling must be "none"'],
    ];
    for (const [broken, message] of cases) {
      const failures = staffConsoleFailures(goodTree({ [CONSOLE_WRANGLER]: JSON.stringify(broken) }), NO_SECRETS);
      expect(failures.some((failure) => failure.includes(message)), message).toBe(true);
    }
  });

  it('a console Worker that serves anything before verifying Access, or on any hostname', () => {
    const early = GOOD_WORKER.replace('  const identity = await verifyAccessJwt(token);', '  if (url.pathname === "/x") return serveAsset(request, url, env);\n  const identity = await verifyAccessJwt(token);');
    expect(staffConsoleFailures(goodTree({ [CONSOLE_WORKER]: early }), NO_SECRETS)).toContainEqual(expect.stringContaining('serveAsset runs before the Access token is verified'));
    const anyHost = GOOD_WORKER.replace('  if (url.hostname !== env.CONSOLE_HOST) return null;\n', '');
    expect(staffConsoleFailures(goodTree({ [CONSOLE_WORKER]: anyHost }), NO_SECRETS)).toContainEqual(expect.stringContaining('must answer only on CONSOLE_HOST'));
    const noAccess = GOOD_WORKER.replace('verifyAccessJwt(token)', 'true');
    expect(staffConsoleFailures(goodTree({ [CONSOLE_WORKER]: noAccess }), NO_SECRETS)).toContainEqual(expect.stringContaining('must verify the Cloudflare Access token'));
  });

  it('a console link signed with the media secret', () => {
    const root = goodTree({ 'worker/console/link.ts': 'export const secret = (env) => env.SIGNING_SECRET;' });
    expect(staffConsoleFailures(root, NO_SECRETS)).toContainEqual(expect.stringContaining('never SIGNING_SECRET'));
  });

  it('a console entry without the text-input guard, or with a Service Worker', () => {
    const root = goodTree({ [CONSOLE_ENTRY]: "navigator.serviceWorker.register('/sw.js');" });
    const failures = staffConsoleFailures(root, NO_SECRETS);
    expect(failures).toContainEqual(expect.stringContaining('must call installTextInputSecurity()'));
    expect(failures).toContainEqual(expect.stringContaining('must not register a Service Worker'));
  });

  it('an unpublished single-label hostname anywhere outside a test', () => {
    const root = goodTree({ 'docs/runbook.md': 'Open https://q7w2e9r4t6y8u1i3o5p0.immitrip.com/ to manage.' });
    expect(staffConsoleFailures(root, NO_SECRETS)).toEqual([expect.stringContaining('docs/runbook.md: names q7w2e9r4t6y8u1i3o5p0.immitrip.com')]);
    // Nested names and test fixtures are not the console's (it is a single label under the zone).
    expect(staffConsoleFailures(goodTree({ 'docs/a.md': 'foo.ads.immitrip.com', 'src/x.test.ts': "'evil.immitrip.com'" }), NO_SECRETS)).toEqual([]);
  });

  it('the secret hostname in ANY file — test, doc or code — once the secrets file is present', () => {
    const root = goodTree({
      '.env.console-secrets': 'CONSOLE_HOST=q7w2e9r4t6y8u1i3o5p0.immitrip.com\n',
      'src/x.test.ts': "const host = 'q7w2e9r4t6y8u1i3o5p0';",
    });
    expect(knownConsoleHost(root, {})).toBe('q7w2e9r4t6y8u1i3o5p0.immitrip.com');
    expect(staffConsoleFailures(root, {})).toEqual([expect.stringContaining("src/x.test.ts: contains the staff console's secret hostname")]);
  });
});

describe('built output', () => {
  it('a public build with a console chunk, console code or the console name fails; a clean one passes', () => {
    const host = 'q7w2e9r4t6y8u1i3o5p0.immitrip.com';
    const clean = tree({ 'index.html': '<script src="/assets/main-a1.js"></script>', 'assets/main-a1.js': 'fetch("/api/social/x")' });
    expect(builtOutputFailures(clean, 'public', host)).toEqual([]);
    const dirty = tree({
      'assets/AdminPage-Zx1.js': 'x',
      'assets/main-a1.js': 'fetch("/api/console/identity")',
      'assets/other-b2.js': `const h = "${host}"`,
    });
    const failures = builtOutputFailures(dirty, 'public', host);
    expect(failures).toContainEqual(expect.stringContaining('assets/AdminPage-Zx1.js: a console chunk in the public build'));
    expect(failures).toContainEqual(expect.stringContaining('assets/main-a1.js: carries console code'));
    expect(failures).toContainEqual(expect.stringContaining("assets/other-b2.js: contains the staff console's secret hostname"));
  });

  it('a console build must be the console alone', () => {
    const good = tree({ 'console.html': '<div id="root"></div>', 'assets/console-a.js': 'x' });
    expect(builtOutputFailures(good, 'console', null)).toEqual([]);
    const mixed = tree({ 'console.html': 'x', 'sw.js': 'x', '_headers': 'x' });
    expect(builtOutputFailures(mixed, 'console', null)).toEqual([
      expect.stringContaining('sw.js: belongs to the public site'),
      expect.stringContaining('_headers: belongs to the public site'),
    ]);
  });
});
