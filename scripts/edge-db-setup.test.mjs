import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ACCOUNT_ID,
  HOSTNAME,
  ORIGINS,
  RESOURCES,
  ZONE_ID,
  dnsTarget,
  hyperdriveCommands,
  ingressMatches,
  parseOrigin,
  policyMatches,
  renderCloudInit,
  run,
  sshCidr,
} from './edge-db-setup.mjs';

const API_TOKEN = 'cf-edge-setup-token-NEVER-PRINTED-0123456789';
const TUNNEL_TOKEN = 'eyJhIjoiMTdjNWIxZTA4ZTFlODhjZTFkNjQ5MGFiMjhkZGM0YTMiLCJ0IjoidHVubmVsLTEiLCJzIjoic2VjcmV0In0=';
const CLIENT_SECRET = 'client-secret-NEVER-PRINTED-abcdefghijklmnopqrstuvwxyz0123456789';
const ROTATED_SECRET = 'rotated-secret-NEVER-PRINTED-zyxwvutsrqponmlkjihgfedcba9876543210';
const SECRETS = [API_TOKEN, TUNNEL_TOKEN, CLIENT_SECRET, ROTATED_SECRET];
const TEMPLATE = fs.readFileSync(path.resolve('infra/edge-db/cloud-init.yaml'), 'utf8');
const LIGHTSAIL_TEMPLATE = fs.readFileSync(path.resolve('infra/edge-db/lightsail-launch.sh'), 'utf8');

const dirs = [];
const tmp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-db-setup-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A repository double: the cloud-init template, optionally a cloudflare-pro-setup/.env with the token. */
function repo({ envToken } = {}) {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'infra', 'edge-db'), { recursive: true });
  fs.writeFileSync(path.join(root, 'infra', 'edge-db', 'cloud-init.yaml'), TEMPLATE);
  fs.writeFileSync(path.join(root, 'infra', 'edge-db', 'lightsail-launch.sh'), LIGHTSAIL_TEMPLATE);
  if (envToken) {
    fs.mkdirSync(path.join(root, 'cloudflare-pro-setup'), { recursive: true });
    fs.writeFileSync(path.join(root, 'cloudflare-pro-setup', '.env'), `ZONE_NAME=immitrip.com\nCLOUDFLARE_EDGE_SETUP_TOKEN=${envToken}\n`);
  }
  return root;
}

/**
 * A Cloudflare API double holding the account's state in memory. It checks the bearer token on
 * every call, answers the exact paths the script uses, and records every request.
 */
function cloudflare({ failFirst = 0, failStatus = 500, deny = false, connected = false } = {}) {
  const state = { tunnels: [], configs: new Map(), dns: [], tokens: [], apps: [], policies: new Map() };
  const calls = [];
  let sequence = 0;
  let failures = failFirst;
  const id = (prefix) => `${prefix}-${(sequence += 1).toString().padStart(4, '0')}`;
  const ok = (result, status = 200) => new Response(JSON.stringify({ success: true, result, errors: [], messages: [] }), { status });
  const fail = (status, code, message) => new Response(JSON.stringify({ success: false, result: null, errors: [{ code, message }] }), { status });

  const fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const u = new URL(url);
    if (!u.pathname.startsWith('/client/v4/')) return fail(404, 7000, `not the v4 API: ${u.pathname}`);
    // Routes below are written without the API base, like the script's own paths.
    const p = u.pathname.slice('/client/v4'.length);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, path: p, query: Object.fromEntries(u.searchParams), body });
    if ((init.headers ?? {}).authorization !== `Bearer ${API_TOKEN}`) return fail(401, 9109, 'Invalid access token');
    if (deny && method !== 'GET') return fail(403, 10000, 'Authentication error');
    if (failures > 0) {
      failures -= 1;
      return fail(failStatus, 1000, 'upstream unavailable');
    }
    const A = `/accounts/${ACCOUNT_ID}`;
    const Z = `/zones/${ZONE_ID}`;
    let m;

    if (p === `${A}/cfd_tunnel` && method === 'GET') {
      return ok(state.tunnels.filter((t) => (u.searchParams.get('is_deleted') === 'false' ? !t.deleted_at : true) && (!u.searchParams.get('name') || t.name === u.searchParams.get('name'))));
    }
    if (p === `${A}/cfd_tunnel` && method === 'POST') {
      const tunnel = { id: id('tunnel'), name: body.name, config_src: body.config_src, status: connected ? 'healthy' : 'inactive', deleted_at: null, connections: connected ? [{ id: 'conn-1' }] : [] };
      state.tunnels.push(tunnel);
      return ok(tunnel);
    }
    if ((m = /^\/accounts\/[^/]+\/cfd_tunnel\/([^/]+)\/token$/.exec(p)) && method === 'GET') {
      return state.tunnels.some((t) => t.id === m[1] && !t.deleted_at) ? ok(TUNNEL_TOKEN) : fail(404, 1000, 'tunnel not found');
    }
    if ((m = /^\/accounts\/[^/]+\/cfd_tunnel\/([^/]+)\/configurations$/.exec(p))) {
      if (!state.tunnels.some((t) => t.id === m[1] && !t.deleted_at)) return fail(404, 1000, 'tunnel not found');
      if (method === 'GET') return ok({ tunnel_id: m[1], config: state.configs.get(m[1]) ?? null, source: 'cloudflare', version: 1 });
      if (method === 'PUT') {
        // The API echoes an empty originRequest on each rule — the script must not care.
        const config = { ingress: body.config.ingress.map((rule) => ({ ...rule, originRequest: {} })) };
        state.configs.set(m[1], config);
        return ok({ tunnel_id: m[1], config, source: 'cloudflare', version: 2 });
      }
    }
    if ((m = /^\/accounts\/[^/]+\/cfd_tunnel\/([^/]+)\/connections$/.exec(p)) && method === 'DELETE') {
      const tunnel = state.tunnels.find((t) => t.id === m[1]);
      if (!tunnel) return fail(404, 1000, 'tunnel not found');
      // Cleanup removes stale connections only; a live cloudflared keeps its connection.
      return ok(null);
    }
    if ((m = /^\/accounts\/[^/]+\/cfd_tunnel\/([^/]+)$/.exec(p))) {
      const tunnel = state.tunnels.find((t) => t.id === m[1] && !t.deleted_at);
      if (!tunnel) return fail(404, 1000, 'tunnel not found');
      if (method === 'GET') return ok(tunnel);
      if (method === 'DELETE') {
        if (tunnel.connections.length > 0) return fail(400, 1016, 'The tunnel must have no active connections');
        tunnel.deleted_at = '2026-10-08T12:00:00Z';
        return ok(tunnel);
      }
    }
    if (p === `${Z}/dns_records` && method === 'GET') {
      return ok(state.dns.filter((r) => (!u.searchParams.get('type') || r.type === u.searchParams.get('type')) && (!u.searchParams.get('name') || r.name === u.searchParams.get('name'))));
    }
    if (p === `${Z}/dns_records` && method === 'POST') {
      const record = { id: id('dns'), type: body.type, name: body.name, content: body.content, proxied: body.proxied, ttl: body.ttl, comment: body.comment ?? null };
      state.dns.push(record);
      return ok(record);
    }
    if ((m = /^\/zones\/[^/]+\/dns_records\/([^/]+)$/.exec(p))) {
      const record = state.dns.find((r) => r.id === m[1]);
      if (!record) return fail(404, 81044, 'Record does not exist');
      if (method === 'GET') return ok(record);
      if (method === 'PATCH') { Object.assign(record, body); return ok(record); }
      if (method === 'DELETE') { state.dns.splice(state.dns.indexOf(record), 1); return ok({ id: record.id }); }
    }
    if (p === `${A}/access/service_tokens` && method === 'GET') return ok(state.tokens.map(({ client_secret, ...rest }) => rest));
    if (p === `${A}/access/service_tokens` && method === 'POST') {
      const token = { id: id('svctoken'), name: body.name, duration: body.duration, enabled: true, client_id: `${id('clientid')}.access`, client_secret: CLIENT_SECRET };
      state.tokens.push(token);
      return ok(token);
    }
    if ((m = /^\/accounts\/[^/]+\/access\/service_tokens\/([^/]+)\/rotate$/.exec(p)) && method === 'POST') {
      const token = state.tokens.find((t) => t.id === m[1]);
      if (!token) return fail(404, 12130, 'service token not found');
      token.client_secret = ROTATED_SECRET;
      return ok({ ...token, previous_client_secret_expires_at: body?.previous_client_secret_expires_at ?? null });
    }
    if ((m = /^\/accounts\/[^/]+\/access\/service_tokens\/([^/]+)$/.exec(p)) && method === 'DELETE') {
      const index = state.tokens.findIndex((t) => t.id === m[1]);
      if (index < 0) return fail(404, 12130, 'service token not found');
      return ok(state.tokens.splice(index, 1)[0]);
    }
    if (p === `${A}/access/apps` && method === 'GET') return ok(state.apps);
    if (p === `${A}/access/apps` && method === 'POST') {
      const app = { id: id('app'), name: body.name, type: body.type, domain: body.domain, session_duration: body.session_duration, app_launcher_visible: body.app_launcher_visible, allowed_idps: body.allowed_idps, auto_redirect_to_identity: body.auto_redirect_to_identity };
      state.apps.push(app);
      state.policies.set(app.id, []);
      return ok(app);
    }
    if ((m = /^\/accounts\/[^/]+\/access\/apps\/([^/]+)\/policies$/.exec(p))) {
      if (!state.apps.some((a) => a.id === m[1])) return fail(404, 12130, 'application not found');
      if (method === 'GET') return ok(state.policies.get(m[1]) ?? []);
      if (method === 'POST') {
        const policy = { id: id('policy'), name: body.name, decision: body.decision, include: body.include, exclude: body.exclude ?? [], require: body.require ?? [], precedence: body.precedence };
        state.policies.get(m[1]).push(policy);
        return ok(policy);
      }
    }
    if ((m = /^\/accounts\/[^/]+\/access\/apps\/([^/]+)\/policies\/([^/]+)$/.exec(p)) && method === 'DELETE') {
      const list = state.policies.get(m[1]) ?? [];
      const index = list.findIndex((policy) => policy.id === m[2]);
      if (index < 0) return fail(404, 12130, 'policy not found');
      return ok(list.splice(index, 1)[0]);
    }
    if ((m = /^\/accounts\/[^/]+\/access\/apps\/([^/]+)$/.exec(p))) {
      const app = state.apps.find((a) => a.id === m[1]);
      if (!app) return fail(404, 12130, 'application not found');
      if (method === 'GET') return ok(app);
      if (method === 'DELETE') { state.apps.splice(state.apps.indexOf(app), 1); state.policies.delete(app.id); return ok({ id: app.id }); }
    }
    return fail(404, 7000, `No route for ${method} ${p}`);
  };
  return { fetch, calls, state, writes: () => calls.filter((c) => c.method !== 'GET') };
}

async function exec(argv, { api = cloudflare(), env = { CLOUDFLARE_EDGE_SETUP_TOKEN: API_TOKEN }, repoRoot = repo() } = {}) {
  const lines = [];
  const errors = [];
  const code = await run(argv, {
    fetch: api.fetch,
    env,
    repoRoot,
    sleep: async () => {},
    now: () => new Date('2026-10-08T12:00:00.000Z'),
    stdout: (line) => lines.push(line),
    stderr: (line) => errors.push(line),
  });
  const text = `${lines.join('\n')}\n${errors.join('\n')}`;
  // The invariant every case shares: no secret ever reaches a terminal.
  for (const secret of SECRETS) expect(text).not.toContain(secret);
  return { code, lines, errors, text, api, repoRoot };
}

describe('pure pieces', () => {
  it('knows exactly two origins and the Supavisor tenant user', () => {
    expect(parseOrigin(undefined)).toBe(ORIGINS.direct);
    expect(parseOrigin('pooler')).toBe(ORIGINS.pooler);
    expect(() => parseOrigin('db.evil.example')).toThrow(/direct|pooler/);
    expect(hyperdriveCommands(ORIGINS.pooler).join('\n')).toContain('--user himmih_edge.aqntoiismiwfjnknjhyk');
    expect(hyperdriveCommands(ORIGINS.direct).join('\n')).toContain('--user himmih_edge ');
  });

  it('matches the tunnel ingress, the proxied CNAME and the one-token policy strictly', () => {
    const good = { ingress: [{ hostname: HOSTNAME, service: `tcp://${ORIGINS.direct}:5432`, originRequest: {} }, { service: 'http_status:404' }] };
    expect(ingressMatches(good, ORIGINS.direct)).toBe(true);
    expect(ingressMatches(good, ORIGINS.pooler)).toBe(false);
    expect(ingressMatches({ ingress: [good.ingress[0]] }, ORIGINS.direct)).toBe(false);
    expect(ingressMatches(null, ORIGINS.direct)).toBe(false);
    expect(dnsMatchesCase({ type: 'CNAME', content: dnsTarget('t1'), proxied: true }, 't1')).toBe(true);
    expect(dnsMatchesCase({ type: 'CNAME', content: dnsTarget('t1'), proxied: false }, 't1')).toBe(false);
    const policy = { decision: 'non_identity', include: [{ service_token: { token_id: 'tok' } }], exclude: [], require: [] };
    expect(policyMatches(policy, 'tok')).toBe(true);
    expect(policyMatches({ ...policy, decision: 'allow' }, 'tok')).toBe(false);
    expect(policyMatches({ ...policy, include: [...policy.include, { everyone: {} }] }, 'tok')).toBe(false);
    expect(policyMatches({ ...policy, require: [{ ip: { ip: '0.0.0.0/0' } }] }, 'tok')).toBe(false);
    expect(policyMatches(policy, 'other')).toBe(false);
  });

  it('renders the template with the token once and the SSH rule only when asked', () => {
    const rendered = renderCloudInit(TEMPLATE, TUNNEL_TOKEN);
    expect(rendered).toContain(`cloudflared service install ${TUNNEL_TOKEN}`);
    expect(rendered).not.toContain('__TUNNEL_TOKEN__');
    expect(rendered).toContain('# __SSH_FROM__');
    expect(rendered).not.toMatch(/^\s+- ufw allow/m);
    const withSsh = renderCloudInit(TEMPLATE, TUNNEL_TOKEN, '203.0.113.7');
    expect(withSsh).toContain('  - ufw allow proto tcp from 203.0.113.7/32 to any port 22');
    expect(withSsh).not.toContain('__SSH_FROM__');
    expect(sshCidr('2001:db8::1')).toBe('2001:db8::1/128');
    expect(() => sshCidr('not-an-ip')).toThrow(/one IP address/);
    expect(() => renderCloudInit(TEMPLATE.replace('__TUNNEL_TOKEN__', 'x'), TUNNEL_TOKEN)).toThrow(/exactly once/);
    expect(() => renderCloudInit(TEMPLATE, 'short')).toThrow(/does not look like/);
  });

  it('ships a template with no secret, no inbound rule and the cloudflared apt source Cloudflare documents', () => {
    expect(TEMPLATE.startsWith('#cloud-config')).toBe(true);
    expect(TEMPLATE).toContain('deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared noble main');
    expect(TEMPLATE).toContain('https://pkg.cloudflare.com/cloudflare-main.gpg');
    // The apt source is written only once its keyring can exist: deferred past package_update_upgrade_install,
    // or the first `apt-get update` refuses the repository and cloud-init ends the boot in `status: error`.
    const sourceEntry = /- path: \/etc\/apt\/sources\.list\.d\/cloudflared\.list\n(?:\s+\S.*\n)*?\s+content: \|/.exec(TEMPLATE);
    expect(sourceEntry, 'the cloudflared.list write_files entry').toBeTruthy();
    expect(sourceEntry[0]).toContain('defer: true');
    expect(TEMPLATE.indexOf('cloudflare-main.gpg -o /usr/share/keyrings')).toBeGreaterThan(0);
    // apt waits for the dpkg lock the apt-daily timer may hold on first boot instead of giving up.
    expect(TEMPLATE).toContain('- apt-get -o DPkg::Lock::Timeout=300 update');
    expect(TEMPLATE).toContain('- apt-get -o DPkg::Lock::Timeout=300 install -y cloudflared');
    expect(TEMPLATE).not.toMatch(/^\s+- apt-get (?:update|install)/m);
    expect(TEMPLATE).toContain('ufw default deny incoming');
    expect(TEMPLATE).toContain('ufw default allow outgoing');
    expect(TEMPLATE).not.toMatch(/^\s+- ufw allow/m);
    expect(TEMPLATE).toContain('PasswordAuthentication no');
    expect(TEMPLATE).toContain('PermitRootLogin no');
    expect(TEMPLATE).toContain('Automatic-Reboot-Time "04:30"');
    expect(TEMPLATE).toContain('RestartSec=5');
    expect(TEMPLATE).toContain('Restart=always');
    expect(TEMPLATE.split('__TUNNEL_TOKEN__').length - 1).toBe(1);
    expect(TEMPLATE).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}/);
  });
});

function dnsMatchesCase(record, tunnelId) {
  return record.type === 'CNAME' && record.content === dnsTarget(tunnelId) && record.proxied === true;
}

describe('plan', () => {
  it('lists five creations on an empty account and writes nothing', async () => {
    const r = await exec(['plan']);
    expect(r.code).toBe(0);
    const creates = r.lines.filter((line) => /^\s+\+ /.test(line));
    expect(creates).toHaveLength(5);
    for (const resource of RESOURCES) expect(r.text).toMatch(new RegExp(`\\+ ${resource}\\s+create:`));
    expect(r.api.writes()).toHaveLength(0);
    expect(r.text).toContain('5 to create');
  });

  it('is the default command and never writes even when the API would let it', async () => {
    const r = await exec([]);
    expect(r.code).toBe(0);
    expect(r.api.writes()).toHaveLength(0);
  });
});

describe('apply', () => {
  it('refuses to start without --secrets-out while the token does not exist, before any write', async () => {
    const r = await exec(['apply']);
    expect(r.code).toBe(2);
    expect(r.text).toContain('--secrets-out');
    expect(r.api.writes()).toHaveLength(0);
  });

  it('refuses a secrets file inside the repository', async () => {
    const root = repo();
    const r = await exec(['apply', '--secrets-out', path.join(root, 'secrets.json')], { repoRoot: root });
    expect(r.code).toBe(2);
    expect(r.text).toContain('outside the repository');
    expect(r.api.calls).toHaveLength(0);
  });

  it('creates the five resources, reads each back, writes the client secret only to the file, and is idempotent', async () => {
    const api = cloudflare();
    const secrets = path.join(tmp(), 'edge-db-secrets.json');
    const first = await exec(['apply', '--secrets-out', secrets], { api });
    expect(first.code).toBe(0);
    expect(first.text).toContain('5 created');
    const tunnel = api.state.tunnels[0];
    expect(tunnel.config_src).toBe('cloudflare');
    expect(api.state.configs.get(tunnel.id).ingress.map((rule) => rule.service)).toEqual([`tcp://${ORIGINS.direct}:5432`, 'http_status:404']);
    expect(api.state.configs.get(tunnel.id).ingress[0].hostname).toBe(HOSTNAME);
    expect(api.state.dns[0]).toMatchObject({ type: 'CNAME', name: HOSTNAME, content: `${tunnel.id}.cfargotunnel.com`, proxied: true });
    expect(api.state.tokens[0]).toMatchObject({ name: 'himmih-edge-db-hyperdrive', duration: 'forever' });
    expect(api.state.apps[0]).toMatchObject({ name: 'himmih-edge-db', type: 'self_hosted', domain: HOSTNAME, app_launcher_visible: false, allowed_idps: [] });
    const policy = api.state.policies.get(api.state.apps[0].id)[0];
    expect(policy).toMatchObject({ decision: 'non_identity', include: [{ service_token: { token_id: api.state.tokens[0].id } }], precedence: 1 });
    // Every write is followed by a read of what was written.
    const sequence = api.calls.map((c) => `${c.method} ${c.path.replace(/\/(tunnel|dns|app|svctoken|policy)-\d{4}/g, '/<id>')}`);
    for (const write of ['POST /accounts/17c5b1e08e1e88ce1d6490ab28ddc4a3/cfd_tunnel', `PUT /accounts/${ACCOUNT_ID}/cfd_tunnel/<id>/configurations`, `POST /zones/${ZONE_ID}/dns_records`, `POST /accounts/${ACCOUNT_ID}/access/service_tokens`, `POST /accounts/${ACCOUNT_ID}/access/apps`, `POST /accounts/${ACCOUNT_ID}/access/apps/<id>/policies`]) {
      const at = sequence.indexOf(write);
      expect(at, write).toBeGreaterThanOrEqual(0);
      expect(sequence[at + 1].startsWith('GET ')).toBe(true);
    }
    // The secret went to the file and nowhere else.
    const saved = JSON.parse(fs.readFileSync(secrets, 'utf8'));
    expect(saved.client_secret).toBe(CLIENT_SECRET);
    expect(saved.client_id).toBe(api.state.tokens[0].client_id);
    expect(saved.service_token_id).toBe(api.state.tokens[0].id);

    const second = await exec(['apply', '--secrets-out', secrets], { api });
    expect(second.code).toBe(0);
    expect(second.text).toContain('0 created, 0 updated');
    expect(second.api.writes().length).toBe(first.api.writes().length);
    const planned = await exec(['plan'], { api });
    expect(planned.text).toContain('5 unchanged');
    expect(planned.lines.filter((line) => /^\s+\+ /.test(line))).toHaveLength(0);
  });

  it('repairs a DNS record that lost its proxy and a configuration that drifted, without recreating anything', async () => {
    const api = cloudflare();
    const secrets = path.join(tmp(), 'secrets.json');
    await exec(['apply', '--secrets-out', secrets], { api });
    api.state.dns[0].proxied = false;
    api.state.configs.set(api.state.tunnels[0].id, { ingress: [{ hostname: HOSTNAME, service: 'tcp://127.0.0.1:5432' }, { service: 'http_status:404' }] });
    const planned = await exec(['plan'], { api });
    expect(planned.text).toMatch(/~ DNS record\s+update:/);
    expect(planned.text).toMatch(/~ tunnel configuration\s+update:/);
    const r = await exec(['apply'], { api });
    expect(r.code).toBe(0);
    expect(r.text).toContain('0 created, 2 updated');
    expect(api.state.dns[0].proxied).toBe(true);
    expect(api.state.configs.get(api.state.tunnels[0].id).ingress[0].service).toBe(`tcp://${ORIGINS.direct}:5432`);
    expect(api.state.tunnels).toHaveLength(1);
    expect(api.state.tokens).toHaveLength(1);
  });

  it('selects the Supavisor session fallback with --origin pooler', async () => {
    const api = cloudflare();
    const r = await exec(['apply', '--origin', 'pooler', '--secrets-out', path.join(tmp(), 's.json')], { api });
    expect(r.code).toBe(0);
    expect(api.state.configs.get(api.state.tunnels[0].id).ingress[0].service).toBe(`tcp://${ORIGINS.pooler}:5432`);
    const bad = await exec(['apply', '--origin', 'db.other.example', '--secrets-out', path.join(tmp(), 's.json')]);
    expect(bad.code).toBe(2);
    expect(bad.api.calls).toHaveLength(0);
  });

  it('refuses an application whose policy is not ours instead of widening or narrowing it silently', async () => {
    const api = cloudflare();
    await exec(['apply', '--secrets-out', path.join(tmp(), 's.json')], { api });
    const app = api.state.apps[0];
    api.state.policies.get(app.id)[0].include.push({ everyone: {} });
    const planned = await exec(['plan'], { api });
    expect(planned.code).toBe(1);
    expect(planned.text).toMatch(/! Access application\s+conflict:/);
    const writesBefore = api.writes().length;
    const r = await exec(['apply'], { api });
    expect(r.code).toBe(2);
    expect(api.writes().length).toBe(writesBefore);
  });
});

describe('render-cloud-init', () => {
  it('writes the token into the copy at --out only, never to the template or the terminal', async () => {
    const api = cloudflare();
    await exec(['apply', '--secrets-out', path.join(tmp(), 's.json')], { api });
    const root = repo();
    const outFile = path.join(tmp(), 'rendered', 'cloud-init.yaml');
    // The double already holds apply's six writes; rendering must add none of its own.
    const writesBefore = api.writes().length;
    const r = await exec(['render-cloud-init', '--out', outFile], { api, repoRoot: root });
    expect(r.code).toBe(0);
    const rendered = fs.readFileSync(outFile, 'utf8');
    expect(rendered).toContain(`cloudflared service install ${TUNNEL_TOKEN}`);
    expect(rendered).not.toContain('__TUNNEL_TOKEN__');
    expect(fs.readFileSync(path.join(root, 'infra', 'edge-db', 'cloud-init.yaml'), 'utf8')).toBe(TEMPLATE);
    expect(r.text).toContain('the file contains the tunnel token');
    expect(r.api.writes()).toHaveLength(writesBefore);
    expect(r.api.calls.some((c) => c.method === 'GET' && c.path.endsWith('/token'))).toBe(true);
  });

  it('adds the SSH rule for one address when asked, and refuses an --out inside the repository or without a tunnel', async () => {
    const api = cloudflare();
    await exec(['apply', '--secrets-out', path.join(tmp(), 's.json')], { api });
    const outFile = path.join(tmp(), 'ci.yaml');
    const r = await exec(['render-cloud-init', '--out', outFile, '--ssh-from', '198.51.100.9'], { api });
    expect(r.code).toBe(0);
    expect(fs.readFileSync(outFile, 'utf8')).toContain('ufw allow proto tcp from 198.51.100.9/32 to any port 22');
    const root = repo();
    const inside = await exec(['render-cloud-init', '--out', path.join(root, 'infra', 'edge-db', 'rendered.yaml')], { api, repoRoot: root });
    expect(inside.code).toBe(2);
    expect(inside.text).toContain('outside the repository');
    expect(inside.api.calls.length).toBe(r.api.calls.length);
    const badIp = await exec(['render-cloud-init', '--out', path.join(tmp(), 'x.yaml'), '--ssh-from', 'home'], { api });
    expect(badIp.code).toBe(2);
    const noTunnel = await exec(['render-cloud-init', '--out', path.join(tmp(), 'y.yaml')]);
    expect(noTunnel.code).toBe(1);
    expect(noTunnel.text).toContain('run apply first');
  });

  it('renders the Lightsail launch script (POSIX sh) with --template, and refuses any other path', async () => {
    const api = cloudflare();
    await exec(['apply', '--secrets-out', path.join(tmp(), 's.json')], { api });
    const root = repo();
    const outFile = path.join(tmp(), 'launch.sh');
    const r = await exec(['render-cloud-init', '--out', outFile, '--template', 'infra/edge-db/lightsail-launch.sh'], { api, repoRoot: root });
    expect(r.code).toBe(0);
    const rendered = fs.readFileSync(outFile, 'utf8');
    expect(rendered.startsWith('#!/bin/sh\n')).toBe(true);
    expect(rendered).toContain(`cloudflared service install "$TUNNEL_TOKEN"`);
    expect(rendered).toContain(`TUNNEL_TOKEN='${TUNNEL_TOKEN}'`);
    expect(rendered).not.toContain('__TUNNEL_TOKEN__');
    // Lightsail runs the launch script with dash: no bash-only syntax in the code (comments may
    // name it — the header explains why the bash template failed there).
    const code = rendered.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');
    expect(code).not.toMatch(/pipefail|\[\[|function \w+\(\)|\$\{[A-Z_]+:-|\$\{#/);
    expect(code).toContain('set -eu\n');
    expect(fs.readFileSync(path.join(root, 'infra', 'edge-db', 'lightsail-launch.sh'), 'utf8')).toBe(LIGHTSAIL_TEMPLATE);
    for (const secret of SECRETS) expect(r.text).not.toContain(secret);
    // --ssh-from writes the rule in shell syntax here (a list item only in #cloud-config user-data).
    const withSsh = path.join(tmp(), 'launch-ssh.sh');
    const s = await exec(['render-cloud-init', '--out', withSsh, '--template', 'infra/edge-db/lightsail-launch.sh', '--ssh-from', '198.51.100.9'], { api, repoRoot: root });
    expect(s.code).toBe(0);
    const sshRendered = fs.readFileSync(withSsh, 'utf8');
    expect(sshRendered).toMatch(/^ufw allow proto tcp from 198\.51\.100\.9\/32 to any port 22 comment operator-temporary$/m);
    expect(sshRendered).not.toContain('__SSH_FROM__');
    expect(sshRendered).not.toMatch(/^\s+- ufw allow/m);
    const stray = await exec(['render-cloud-init', '--out', path.join(tmp(), 'z.sh'), '--template', 'infra/edge-db/other.sh'], { api, repoRoot: root });
    expect(stray.code).not.toBe(0);
    expect(stray.text).toContain('--template must be one of');
  });
});

describe('hyperdrive-command', () => {
  it('prints the wrangler steps with placeholders and environment variables, no values and no network', async () => {
    const r = await exec(['hyperdrive-command'], { env: {} });
    expect(r.code).toBe(0);
    expect(r.api.calls).toHaveLength(0);
    expect(r.text).toContain('wrangler cert upload certificate-authority --ca-cert prod-ca-2021.crt --name supabase-prod-ca-2021');
    expect(r.text).toContain('wrangler hyperdrive create himmih-edge-db');
    expect(r.text).toContain(`--host ${HOSTNAME}`);
    expect(r.text).toContain('--caching-disabled');
    expect(r.text).toContain('--origin-connection-limit 8');
    expect(r.text).toContain('--sslmode verify-ca --ca-certificate-id <CA_CERT_ID>');
    expect(r.text).toContain('--password "$HIMMIH_EDGE_PASSWORD"');
    expect(r.text).toContain('--access-client-secret "$CF_ACCESS_CLIENT_SECRET"');
    expect(r.text).not.toMatch(/--port\b/);
    expect(r.text).not.toMatch(/--origin-port\b/);
    const pooler = await exec(['hyperdrive-command', '--origin', 'pooler'], { env: {} });
    expect(pooler.text).toContain('--user himmih_edge.aqntoiismiwfjnknjhyk');
    expect(pooler.text).toContain('--sslmode verify-ca --ca-certificate-id <POOLER_CA_CERT_ID>');
    expect(pooler.text).toContain('openssl s_client -starttls postgres');
  });

  it('never prints `--sslmode require` — TLS without server authentication — for either origin', async () => {
    for (const argv of [['hyperdrive-command'], ['hyperdrive-command', '--origin', 'pooler'], ['hyperdrive-command', '--origin', 'direct']]) {
      const r = await exec(argv, { env: {} });
      expect(r.text, argv.join(' ')).not.toMatch(/--sslmode\s+require\b/);
      expect(r.text, argv.join(' ')).not.toMatch(/sslmode\s*=\s*require\b/);
      const createLines = r.lines.filter((line) => line.includes('--sslmode'));
      expect(createLines.length, argv.join(' ')).toBeGreaterThan(0);
      for (const line of createLines) expect(line, argv.join(' ')).toContain('--sslmode verify-ca --ca-certificate-id <');
    }
  });

  it('names wrangler.worker.jsonc on every wrangler command, so the binding can never land in the Pages project', async () => {
    for (const argv of [['hyperdrive-command'], ['hyperdrive-command', '--origin', 'pooler']]) {
      const r = await exec(argv, { env: {} });
      const commands = r.lines.filter((line) => /^\s*npx wrangler\b/.test(line));
      expect(commands.length, argv.join(' ')).toBeGreaterThanOrEqual(6); // cert upload, create, three updates, delete
      for (const command of commands) expect(command, command).toContain('--config wrangler.worker.jsonc');
      expect(r.text).toContain('Would you like Wrangler to add');
      expect(r.text).toMatch(/answer n/);
    }
  });
});

describe('verify', () => {
  it('passes after apply once the host is connected, and fails on an unproxied record or a missing tunnel', async () => {
    const api = cloudflare({ connected: true });
    await exec(['apply', '--secrets-out', path.join(tmp(), 's.json')], { api });
    const good = await exec(['verify'], { api });
    expect(good.code).toBe(0);
    expect(good.lines.filter((line) => line.includes('FAIL'))).toHaveLength(0);
    expect(good.text).toContain('all checks passed');
    api.state.dns[0].proxied = false;
    const writesBefore = api.writes().length;
    const bad = await exec(['verify'], { api });
    expect(bad.code).toBe(1);
    expect(bad.text).toMatch(/FAIL\s+DNS:/);
    expect(api.writes().length).toBe(writesBefore);
    const empty = await exec(['verify']);
    expect(empty.code).toBe(1);
    expect(empty.text).toContain('is missing — run apply');
  });

  it('reports a tunnel without a connected cloudflared as not healthy', async () => {
    const api = cloudflare();
    await exec(['apply', '--secrets-out', path.join(tmp(), 's.json')], { api });
    const r = await exec(['verify'], { api });
    expect(r.code).toBe(1);
    expect(r.text).toContain('tunnel status is "inactive"');
  });
});

describe('rotate-token', () => {
  it('writes the new secret to the file only and keeps the old secret alive for an hour', async () => {
    const api = cloudflare();
    await exec(['apply', '--secrets-out', path.join(tmp(), 's.json')], { api });
    const file = path.join(tmp(), 'rotated.json');
    const r = await exec(['rotate-token', '--secrets-out', file], { api });
    expect(r.code).toBe(0);
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).client_secret).toBe(ROTATED_SECRET);
    const rotate = api.calls.find((c) => c.path.endsWith('/rotate'));
    expect(rotate.body.previous_client_secret_expires_at).toBe('2026-10-08T13:00:00.000Z');
    expect(r.text).toContain('wrangler hyperdrive update <HYPERDRIVE_CONFIG_ID> --config wrangler.worker.jsonc');
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).use).toContain('--config wrangler.worker.jsonc');
    const missing = await exec(['rotate-token'], { api });
    expect(missing.code).toBe(2);
  });
});

describe('rollback', () => {
  it('refuses without --yes and writes nothing', async () => {
    const api = cloudflare();
    await exec(['apply', '--secrets-out', path.join(tmp(), 's.json')], { api });
    const before = api.writes().length;
    const r = await exec(['rollback'], { api });
    expect(r.code).toBe(2);
    expect(r.text).toContain('nothing was deleted');
    expect(r.text).toContain('re-run with --yes');
    expect(api.writes().length).toBe(before);
    expect(api.state.tunnels.filter((t) => !t.deleted_at)).toHaveLength(1);
  });

  it('deletes everything of ours with --yes, in dependency order, and leaves an empty plan behind', async () => {
    const api = cloudflare();
    await exec(['apply', '--secrets-out', path.join(tmp(), 's.json')], { api });
    const r = await exec(['rollback', '--yes'], { api });
    expect(r.code).toBe(0);
    const deletes = api.calls.filter((c) => c.method === 'DELETE').map((c) => c.path.replace(/-\d{4}/g, ''));
    expect(deletes).toEqual([
      `/accounts/${ACCOUNT_ID}/access/apps/app/policies/policy`,
      `/accounts/${ACCOUNT_ID}/access/apps/app`,
      `/accounts/${ACCOUNT_ID}/access/service_tokens/svctoken`,
      `/zones/${ZONE_ID}/dns_records/dns`,
      `/accounts/${ACCOUNT_ID}/cfd_tunnel/tunnel/connections`,
      `/accounts/${ACCOUNT_ID}/cfd_tunnel/tunnel`,
    ]);
    expect(api.state.apps).toHaveLength(0);
    expect(api.state.tokens).toHaveLength(0);
    expect(api.state.dns).toHaveLength(0);
    expect(api.state.tunnels[0].deleted_at).toBeTruthy();
    const planned = await exec(['plan'], { api });
    expect(planned.lines.filter((line) => /^\s+\+ /.test(line))).toHaveLength(5);
    const again = await exec(['rollback', '--yes'], { api });
    expect(again.code).toBe(0);
    expect(again.text).toContain('nothing of ours exists');
  });

  it('reports a tunnel that still has a live cloudflared instead of pretending', async () => {
    const api = cloudflare({ connected: true });
    await exec(['apply', '--secrets-out', path.join(tmp(), 's.json')], { api });
    const r = await exec(['rollback', '--yes'], { api });
    expect(r.code).toBe(1);
    expect(r.text).toContain('must have no active connections');
    expect(r.text).toContain('still present after rollback: tunnel');
  });
});

describe('the API client', () => {
  it('retries 5xx with backoff at most three times and then fails with Cloudflare\'s error, never the token', async () => {
    const transient = cloudflare({ failFirst: 1 });
    const ok = await exec(['plan'], { api: transient });
    expect(ok.code).toBe(0);
    const permanent = cloudflare({ failFirst: 10, failStatus: 503 });
    const r = await exec(['plan'], { api: permanent });
    expect(r.code).toBe(1);
    expect(permanent.calls).toHaveLength(3);
    expect(r.text).toContain('HTTP 503');
    expect(r.text).toContain('[1000] upstream unavailable');
  });

  it('names the missing permission on a 403 and exits non-zero', async () => {
    const api = cloudflare({ deny: true });
    const r = await exec(['apply', '--secrets-out', path.join(tmp(), 's.json')], { api });
    expect(r.code).toBe(1);
    expect(r.text).toContain('lacks a permission');
    expect(r.text).toContain('stopped: 0 created');
  });

  it('reads the token from cloudflare-pro-setup/.env when the environment has none, and refuses without either', async () => {
    const root = repo({ envToken: API_TOKEN });
    const r = await exec(['plan'], { env: {}, repoRoot: root });
    expect(r.code).toBe(0);
    expect(r.api.calls[0]).toBeTruthy();
    const none = await exec(['plan'], { env: {}, repoRoot: repo() });
    expect(none.code).toBe(2);
    expect(none.text).toContain('CLOUDFLARE_EDGE_SETUP_TOKEN');
    expect(none.api.calls).toHaveLength(0);
  });

  it('rejects unknown commands and options before touching the network', async () => {
    const unknown = await exec(['destroy']);
    expect(unknown.code).toBe(2);
    expect(unknown.api.calls).toHaveLength(0);
    const option = await exec(['plan', '--force']);
    expect(option.code).toBe(2);
    expect(option.api.calls).toHaveLength(0);
  });
});
