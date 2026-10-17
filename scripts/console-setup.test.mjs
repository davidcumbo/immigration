import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  APP_NAME,
  EDGE_MFA_AUTHENTICATORS,
  appMatches,
  desiredApp,
  desiredPolicy,
  generateConsoleHost,
  mask,
  parseSecrets,
  policyMatches,
  run,
  serializeSecrets,
  validConsoleHost,
} from './console-setup.mjs';

const HOST = 'q7w2e9r4t6y8u1i3o5p0.immitrip.com';
const LINK_SECRET = 'L'.repeat(64);
const AUD = 'a'.repeat(64);
const temps = [];

afterEach(() => {
  while (temps.length) fs.rmSync(temps.pop(), { recursive: true, force: true });
});

function secretsFile(values = { CONSOLE_HOST: HOST, CONSOLE_LINK_SECRET: LINK_SECRET, ACCESS_TEAM_DOMAIN: 'https://himmih-test.cloudflareaccess.com' }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'console-setup-'));
  temps.push(dir);
  const file = path.join(dir, '.env.console-secrets');
  if (values) fs.writeFileSync(file, serializeSecrets(values));
  return file;
}

/** A stand-in for the Cloudflare and Supabase APIs that records every call. */
function fakeCloud({ idps = [{ id: 'idp-otp', type: 'onetimepin' }], routes = [], dns = [], policies = [], apps = [] } = {}) {
  const calls = [];
  const state = { routes, dns, policies, apps };
  const ok = (result) => new Response(JSON.stringify({ success: true, result }), { status: 200 });
  const fetch = async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body });
    if (url.startsWith('https://api.supabase.com/')) return new Response(JSON.stringify([{ email: 'boss@example.com' }, { email: 'ana@example.com' }]), { status: 200 });
    const pathname = new URL(url).pathname.replace('/client/v4', '');
    if (pathname.endsWith('/access/identity_providers')) return ok(idps);
    if (pathname.endsWith('/access/policies') && method === 'GET') return ok(state.policies);
    if (pathname.endsWith('/access/policies') && method === 'POST') { const policy = { id: 'pol-1', ...body }; state.policies = [policy]; return ok(policy); }
    if (pathname.includes('/access/policies/') && method === 'PUT') { const policy = { id: 'pol-1', ...body }; state.policies = [policy]; return ok(policy); }
    if (pathname.endsWith('/access/apps') && method === 'GET') return ok(state.apps);
    if (pathname.endsWith('/access/apps') && method === 'POST') { const app = { id: 'app-1', aud: AUD, ...body }; state.apps = [app]; return ok(app); }
    if (pathname.endsWith('/dns_records') && method === 'GET') return ok(state.dns);
    if (pathname.endsWith('/dns_records') && method === 'POST') { state.dns = [{ id: 'dns-1', ...body }]; return ok(state.dns[0]); }
    if (pathname.endsWith('/workers/routes')) return ok(state.routes);
    if (method === 'DELETE') return ok({ id: 'x' });
    return new Response(JSON.stringify({ success: false, errors: [{ code: 7003, message: `unexpected ${method} ${pathname}` }] }), { status: 404 });
  };
  return { fetch, calls, state };
}

function fakeWrangler({ secrets = [] } = {}) {
  const calls = [];
  const spawn = (_root, args, input) => {
    calls.push({ args, input });
    if (args[0] === 'secret' && args[1] === 'list') return { status: 0, stdout: JSON.stringify(secrets.map((name) => ({ name, type: 'secret_text' }))), stderr: '' };
    // wrangler prints the route it deployed: the script must never let the name through.
    if (args[0] === 'deploy') return { status: 0, stdout: `Deployed himmih-console triggers\n  ${HOST}/*\n`, stderr: '' };
    return { status: 0, stdout: 'Success!', stderr: '' };
  };
  return { spawn, calls };
}

async function call(argv, { file, cloud = fakeCloud(), wrangler = fakeWrangler(), repoRoot = os.tmpdir() } = {}) {
  const lines = [];
  const code = await run(argv, {
    env: { CONSOLE_SECRETS_FILE: file, CLOUDFLARE_EDGE_SETUP_TOKEN: 'edge-token', CLOUDFLARE_API_TOKEN: 'wrangler-token', SUPABASE_ACCESS_TOKEN: 'sb' },
    repoRoot,
    fetch: cloud.fetch,
    spawnWrangler: wrangler.spawn,
    sleep: async () => undefined,
    stdout: (line) => lines.push(line),
    stderr: (line) => lines.push(line),
  });
  return { code, output: lines.join('\n'), cloud, wrangler };
}

const writes = (cloud) => cloud.calls.filter((c) => c.method !== 'GET' && !c.url.startsWith('https://api.supabase.com/'));

describe('the secret hostname', () => {
  it('is one random 20-character label under the zone, starting with a letter', () => {
    const names = new Set(Array.from({ length: 200 }, () => generateConsoleHost()));
    expect(names.size).toBe(200);
    for (const name of names) expect(validConsoleHost(name), name).toBe(true);
    // Rejection sampling: a source of all-digit bytes still yields a letter first.
    let calls = 0;
    const digitsThenLetters = (n) => Buffer.from(Array.from({ length: n }, (_, i) => (calls++ === 0 && i < 8 ? 26 : i % 26)));
    expect(generateConsoleHost(digitsThenLetters)).toMatch(/^[a-z]/);
  });

  it('is masked everywhere it could be shown — the full name and the bare label', () => {
    expect(mask(`https://${HOST}/x and ${HOST.split('.')[0]}`, HOST)).toBe('https://‹console host›/x and ‹console host›');
  });
});

describe('the secrets file', () => {
  it('round-trips, ignoring comments and a BOM', () => {
    const values = { CONSOLE_HOST: HOST, CONSOLE_LINK_SECRET: LINK_SECRET, ACCESS_AUD: AUD };
    expect(parseSecrets(`﻿${serializeSecrets(values)}# CONSOLE_HOST=evil\n`)).toEqual(values);
  });

  it('init writes a fresh name and secret, and never replaces an existing file', async () => {
    const file = secretsFile(null);
    const first = await call(['init'], { file });
    expect(first.code).toBe(0);
    const values = parseSecrets(fs.readFileSync(file, 'utf8'));
    expect(validConsoleHost(values.CONSOLE_HOST)).toBe(true);
    expect(values.CONSOLE_LINK_SECRET.length).toBeGreaterThanOrEqual(64);
    expect(first.output).not.toContain(values.CONSOLE_HOST.split('.')[0]);
    const second = await call(['init'], { file });
    expect(second.code).toBe(1);
    expect(parseSecrets(fs.readFileSync(file, 'utf8')).CONSOLE_HOST).toBe(values.CONSOLE_HOST);
  });
});

describe('what Access is told', () => {
  it('admits exactly the staff list, and refuses an empty one', () => {
    expect(desiredPolicy(['a@b.co'])).toMatchObject({ decision: 'allow', include: [{ email: { email: 'a@b.co' } }], require: [], exclude: [] });
    expect(() => desiredPolicy([])).toThrow(/empty/);
    expect(policyMatches(desiredPolicy(['a@b.co', 'c@d.co']), ['a@b.co', 'c@d.co'])).toBe(true);
    expect(policyMatches(desiredPolicy(['a@b.co']), ['a@b.co', 'c@d.co'])).toBe(false);
    expect(policyMatches({ ...desiredPolicy(['a@b.co']), include: [{ everyone: {} }, { email: { email: 'a@b.co' } }] }, ['a@b.co'])).toBe(false);
  });

  it('guards the console host with one login method, short sessions and hardened cookies', () => {
    const app = desiredApp({ host: HOST, policyId: 'p', idpId: 'i', edgeMfa: false });
    expect(app).toMatchObject({
      name: APP_NAME, type: 'self_hosted', domain: HOST, session_duration: '8h', app_launcher_visible: false,
      allowed_idps: ['i'], auto_redirect_to_identity: true, enable_binding_cookie: true, http_only_cookie_attribute: true,
      same_site_cookie_attribute: 'lax', policies: [{ id: 'p', precedence: 1 }],
    });
    expect(app.mfa_config).toBeUndefined();
    expect(desiredApp({ host: HOST, policyId: 'p', idpId: 'i', edgeMfa: true }).mfa_config)
      .toEqual({ mfa_disabled: false, allowed_authenticators: EDGE_MFA_AUTHENTICATORS, session_duration: '8h' });
    expect(EDGE_MFA_AUTHENTICATORS).not.toContain('totp');
    expect(appMatches({ ...app, app_launcher_visible: true }, app)).toBe(false);
    expect(appMatches(app, app)).toBe(true);
  });
});

describe('the commands, against a stand-in Cloudflare', () => {
  it('plan writes nothing and never prints the name', async () => {
    const file = secretsFile();
    const { code, output, cloud } = await call(['plan'], { file });
    expect(code).toBe(0);
    expect(writes(cloud)).toEqual([]);
    expect(output).toContain('Access policy');
    expect(output).not.toContain(HOST.split('.')[0]);
  });

  it('apply: Access first, then the main Worker secret — and no DNS record while no Worker owns the route', async () => {
    const file = secretsFile();
    const { code, output, cloud, wrangler } = await call(['apply'], { file });
    expect(code).toBe(0);
    expect(writes(cloud).map((c) => `${c.method} ${new URL(c.url).pathname.split('/').slice(-2).join('/')}`)).toEqual(['POST access/policies', 'POST access/apps']);
    const put = wrangler.calls.find((c) => c.args[0] === 'secret' && c.args[1] === 'put');
    expect(put.args).toEqual(['secret', 'put', 'CONSOLE_LINK_SECRET', '--config', 'wrangler.worker.jsonc']);
    expect(put.input).toBe(LINK_SECRET);
    expect(parseSecrets(fs.readFileSync(file, 'utf8'))).toMatchObject({ ACCESS_AUD: AUD, ACCESS_APP_ID: 'app-1', ACCESS_POLICY_ID: 'pol-1' });
    expect(output).toContain('DNS record not created yet');
    expect(output).not.toContain(HOST.split('.')[0]);
  });

  it('apply creates the DNS record — proxied, originless — only once the route exists, and keeps an existing link secret', async () => {
    const file = secretsFile();
    const cloud = fakeCloud({ routes: [{ pattern: `${HOST}/*`, script: 'himmih-console' }] });
    const wrangler = fakeWrangler({ secrets: ['CONSOLE_LINK_SECRET'] });
    const { code } = await call(['apply'], { file, cloud, wrangler });
    expect(code).toBe(0);
    const dns = writes(cloud).find((c) => c.url.endsWith('/dns_records'));
    expect(dns.body).toEqual({ type: 'AAAA', name: HOST, content: '100::', proxied: true, ttl: 1 });
    expect(writes(cloud).indexOf(dns)).toBeGreaterThan(writes(cloud).findIndex((c) => c.url.endsWith('/access/apps')));
    expect(wrangler.calls.some((c) => c.args[1] === 'put')).toBe(false);
  });

  it("with no login method configured, the application takes Access's defaults — and still admits only the list", async () => {
    const { code, cloud } = await call(['apply'], { file: secretsFile(), cloud: fakeCloud({ idps: [] }) });
    expect(code).toBe(0);
    const app = writes(cloud).find((c) => c.url.endsWith('/access/apps'));
    expect(app.body).toMatchObject({ allowed_idps: [], auto_redirect_to_identity: false });
    const policy = writes(cloud).find((c) => c.url.endsWith('/access/policies'));
    expect(policy.body.include.every((rule) => Object.keys(rule).join() === 'email')).toBe(true);
  });

  it('apply changes nothing when a foreign record owns the name', async () => {
    const foreign = await call(['apply'], { file: secretsFile(), cloud: fakeCloud({ dns: [{ id: 'd', name: HOST, type: 'CNAME', content: 'evil.example', proxied: false }] }) });
    expect(foreign.code).toBe(1);
    expect(writes(foreign.cloud)).toEqual([]);
    expect(foreign.output).not.toContain(HOST.split('.')[0]);
  });

  it('deploy refuses before Access exists, and masks what wrangler prints', async () => {
    const before = await call(['deploy'], { file: secretsFile() });
    expect(before.code).toBe(1);
    expect(before.wrangler.calls).toEqual([]);
    const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'console-repo-'));
    temps.push(repoRoot);
    fs.mkdirSync(path.join(repoRoot, 'dist-console'));
    fs.writeFileSync(path.join(repoRoot, 'dist-console', 'console.html'), '<div id="root"></div>');
    const file = secretsFile({ CONSOLE_HOST: HOST, CONSOLE_LINK_SECRET: LINK_SECRET, ACCESS_AUD: AUD });
    const { code, output, wrangler } = await call(['deploy'], { file, repoRoot });
    expect(code).toBe(0);
    const deploy = wrangler.calls.find((c) => c.args[0] === 'deploy');
    expect(deploy.args.slice(0, 5)).toEqual(['deploy', '--config', 'wrangler.console.jsonc', '--routes', `${HOST}/*`]);
    expect(output).toContain('‹console host›/*');
    expect(output).not.toContain(HOST.split('.')[0]);
  });

  it('allow narrows the allowlist to chosen staff, refuses anyone else, and apply sends only them', async () => {
    const file = secretsFile();
    const refused = await call(['allow', 'stranger@example.com'], { file });
    expect(refused.code).toBe(1);
    expect(parseSecrets(fs.readFileSync(file, 'utf8')).ACCESS_ALLOWLIST).toBeUndefined();
    expect((await call(['allow', 'Boss@Example.com'], { file })).code).toBe(0);
    expect(parseSecrets(fs.readFileSync(file, 'utf8')).ACCESS_ALLOWLIST).toBe('boss@example.com');
    const { cloud } = await call(['apply'], { file });
    const policy = writes(cloud).find((c) => c.url.endsWith('/access/policies'));
    expect(policy.body.include).toEqual([{ email: { email: 'boss@example.com' } }]);
  });

  it("apply keeps e-mails the owner added in the dashboard, and only adds missing staff", async () => {
    const file = secretsFile();
    const manual = { id: 'pol-1', name: 'himmih-console staff', decision: 'allow', include: [{ email: { email: 'helper@example.com' } }], exclude: [], require: [] };
    const { code, cloud } = await call(['apply'], { file, cloud: fakeCloud({ policies: [manual] }) });
    expect(code).toBe(0);
    const put = writes(cloud).find((c) => c.method === 'PUT' && c.url.includes('/access/policies/'));
    expect(put.body.include.map((rule) => rule.email.email)).toEqual(['ana@example.com', 'boss@example.com', 'helper@example.com']);
  });

  it('rollback is a dry run without --yes; with it, the DNS record goes first and Access last', async () => {
    const existing = {
      dns: [{ id: 'dns-1', name: HOST, type: 'AAAA', content: '100::', proxied: true }],
      policies: [{ id: 'pol-1', name: 'himmih-console staff' }],
      apps: [{ id: 'app-1', domain: HOST }],
    };
    const dry = await call(['rollback'], { file: secretsFile(), cloud: fakeCloud(existing) });
    expect(dry.code).toBe(0);
    expect(writes(dry.cloud)).toEqual([]);
    expect(dry.wrangler.calls).toEqual([]);
    const real = await call(['rollback', '--yes'], { file: secretsFile(), cloud: fakeCloud(existing) });
    expect(real.code).toBe(0);
    expect(writes(real.cloud).map((c) => new URL(c.url).pathname.split('/').slice(-2)[0])).toEqual(['dns_records', 'apps', 'policies']);
    expect(real.wrangler.calls.map((c) => c.args[0])).toEqual(['delete']);
  });
});
