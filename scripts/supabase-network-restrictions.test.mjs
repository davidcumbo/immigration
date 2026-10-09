import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildAllowlist, diffLists, parseCidr, run, validateRecorded } from './supabase-network-restrictions.mjs';

const TOKEN = 'sbp_test_token_never_printed_0123456789';
const REF = 'aqntoiismiwfjnknjhyk';
const dirs = [];
const tmp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netres-test-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

// A Management API double: answers GET with the current lists and remembers what POST applied.
function api(initial = { dbAllowedCidrs: [], dbAllowedCidrsV6: [] }, options = {}) {
  const calls = [];
  let config = { ...initial };
  const fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ method, url, headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : null });
    const u = new URL(url);
    if (options.status) return new Response('{"message":"boom"}', { status: options.status });
    if (method === 'GET' && u.pathname === `/v1/projects/${REF}/network-restrictions`) {
      return new Response(JSON.stringify({ entitlement: 'allowed', config, status: 'applied' }), { status: 200 });
    }
    if (method === 'POST' && u.pathname === `/v1/projects/${REF}/network-restrictions/apply`) {
      config = { dbAllowedCidrs: init.body ? JSON.parse(init.body).dbAllowedCidrs : [], dbAllowedCidrsV6: init.body ? JSON.parse(init.body).dbAllowedCidrsV6 : [] };
      return new Response(JSON.stringify({ entitlement: 'allowed', config, status: 'stored' }), { status: 201 });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetch, calls, current: () => config };
}

async function exec(argv, { initial, status, env = { SUPABASE_ACCESS_TOKEN: TOKEN }, tmpdir = tmp(), repoRoot = tmp() } = {}) {
  const lines = [];
  const errors = [];
  const double = api(initial, { status });
  const code = await run(argv, {
    fetch: double.fetch,
    env,
    tmpdir,
    repoRoot,
    stdout: (l) => lines.push(l),
    stderr: (l) => errors.push(l),
    now: () => new Date('2026-10-08T12:00:00.000Z'),
  });
  const text = `${lines.join('\n')}\n${errors.join('\n')}`;
  // The invariant every case shares: the token never reaches a terminal.
  expect(text).not.toContain(TOKEN);
  return { code, lines, errors, text, calls: double.calls, current: double.current, tmpdir };
}

describe('parseCidr / buildAllowlist', () => {
  it('accepts host routes only, normalising bare addresses', () => {
    expect(parseCidr('203.0.113.7')).toEqual({ kind: 'v4', cidr: '203.0.113.7/32' });
    expect(parseCidr('203.0.113.7/32')).toEqual({ kind: 'v4', cidr: '203.0.113.7/32' });
    expect(parseCidr('2001:DB8::1')).toEqual({ kind: 'v6', cidr: '2001:db8::1/128' });
    expect(parseCidr('2001:db8::1/128')).toEqual({ kind: 'v6', cidr: '2001:db8::1/128' });
  });
  it('refuses anything broader than a host, the whole internet, and junk', () => {
    expect(() => parseCidr('203.0.113.0/24')).toThrow(/broader than a single host/);
    expect(() => parseCidr('10.0.0.0/8')).toThrow(/broader/);
    expect(() => parseCidr('2001:db8::/32')).toThrow(/broader than a single host/);
    expect(() => parseCidr('0.0.0.0/0')).toThrow(/whole internet/);
    expect(() => parseCidr('::/0')).toThrow(/whole internet/);
    expect(() => parseCidr('0.0.0.0/32')).toThrow(/whole internet/);
    expect(() => parseCidr('203.0.113.7/33')).toThrow(/not a valid IPv4/);
    expect(() => parseCidr('203.0.113.7/')).toThrow(/not a valid IPv4/);
    expect(() => parseCidr('db-edge.immitrip.com')).toThrow(/not an IP address/);
    expect(() => parseCidr('')).toThrow(/not an IP address/);
  });
  it('splits the lists by family, refuses empty, duplicate and long lists', () => {
    expect(buildAllowlist(['203.0.113.7/32', '2001:db8::1/128'])).toEqual({ dbAllowedCidrs: ['203.0.113.7/32'], dbAllowedCidrsV6: ['2001:db8::1/128'] });
    expect(() => buildAllowlist([])).toThrow(/nothing to allow/);
    expect(() => buildAllowlist(['203.0.113.7', '203.0.113.7/32'])).toThrow(/listed twice/);
    expect(() => buildAllowlist(['203.0.113.1', '203.0.113.2', '203.0.113.3', '203.0.113.4', '203.0.113.5'])).toThrow(/never holds more than 4/);
  });
  it('lets a recorded deny-all (empty lists) back, and nothing broad', () => {
    expect(validateRecorded({ dbAllowedCidrs: [], dbAllowedCidrsV6: [] })).toEqual({ dbAllowedCidrs: [], dbAllowedCidrsV6: [] });
    expect(() => validateRecorded({ dbAllowedCidrs: ['0.0.0.0/0'], dbAllowedCidrsV6: [] })).toThrow(/whole internet/);
    expect(() => validateRecorded({ dbAllowedCidrs: 'nope' })).toThrow(/state file/);
    expect(diffLists({ dbAllowedCidrs: ['1.1.1.1/32'], dbAllowedCidrsV6: [] }, { dbAllowedCidrs: ['2.2.2.2/32'], dbAllowedCidrsV6: [] }))
      .toEqual({ added: ['2.2.2.2/32'], removed: ['1.1.1.1/32'] });
  });
});

describe('supabase-network-restrictions CLI', () => {
  it('plan is the default and prints the diff without writing', async () => {
    const r = await exec(['--allow', '203.0.113.7/32']);
    expect(r.code).toBe(0);
    expect(r.calls.map((c) => c.method)).toEqual(['GET']);
    expect(r.text).toContain('current: DENY-ALL');
    expect(r.text).toContain('proposed: allowlist  IPv4 203.0.113.7/32');
    expect(r.text).toContain('+1 203.0.113.7/32');
    expect(r.text).toContain('nothing written');
    expect(r.calls[0].headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(fs.readdirSync(r.tmpdir)).toEqual([]);
  });

  it('plan without --allow only shows the current state', async () => {
    const r = await exec(['plan'], { initial: { dbAllowedCidrs: ['198.51.100.9/32'], dbAllowedCidrsV6: [] } });
    expect(r.code).toBe(0);
    expect(r.text).toContain('current: allowlist  IPv4 198.51.100.9/32');
    expect(r.text).toContain('nothing proposed');
    expect(r.calls).toHaveLength(1);
  });

  it('get prints the lists and makes one GET', async () => {
    const r = await exec(['get']);
    expect(r.code).toBe(0);
    expect(r.calls.map((c) => c.method)).toEqual(['GET']);
    expect(r.text).toContain('current: DENY-ALL  IPv4 (none)  IPv6 (none)  [applied]');
  });

  it('apply records the previous lists to the temp directory, replaces the list and prints before/after', async () => {
    const r = await exec(['apply', '--allow', '203.0.113.7', '--allow', '2001:db8::1/128']);
    expect(r.code).toBe(0);
    expect(r.calls.map((c) => c.method)).toEqual(['GET', 'POST', 'GET']);
    expect(r.calls[1].url).toBe(`https://api.supabase.com/v1/projects/${REF}/network-restrictions/apply`);
    expect(r.calls[1].body).toEqual({ dbAllowedCidrs: ['203.0.113.7/32'], dbAllowedCidrsV6: ['2001:db8::1/128'] });
    expect(r.current()).toEqual({ dbAllowedCidrs: ['203.0.113.7/32'], dbAllowedCidrsV6: ['2001:db8::1/128'] });
    expect(r.text).toContain('current: DENY-ALL');
    expect(r.text).toContain('after: allowlist  IPv4 203.0.113.7/32  IPv6 2001:db8::1/128');
    const files = fs.readdirSync(r.tmpdir);
    expect(files).toEqual(['himmih-network-restrictions-2026-10-08T12-00-00-000Z.json']);
    const state = JSON.parse(fs.readFileSync(path.join(r.tmpdir, files[0]), 'utf8'));
    expect(state).toMatchObject({ ref: REF, command: 'apply', previous: { dbAllowedCidrs: [], dbAllowedCidrsV6: [] } });
    expect(r.text).toContain(`rollback --state "${path.join(r.tmpdir, files[0])}"`);
  });

  it('refuses broad, open, empty, long and duplicate allowlists before touching the API', async () => {
    for (const argv of [
      ['apply', '--allow', '203.0.113.0/24'],
      ['apply', '--allow', '0.0.0.0/0'],
      ['apply', '--allow', '::/0'],
      ['apply', '--allow', '2001:db8::/64'],
      ['apply'],
      ['apply', '--allow', '1.1.1.1', '--allow', '1.1.1.1/32'],
      ['apply', '--allow', '1.1.1.1', '--allow', '1.1.1.2', '--allow', '1.1.1.3', '--allow', '1.1.1.4', '--allow', '1.1.1.5'],
      ['plan', '--allow', '10.0.0.0/8'],
    ]) {
      const r = await exec(argv, { env: {} });
      expect(r.code, argv.join(' ')).toBe(2);
      expect(r.calls, argv.join(' ')).toHaveLength(0);
      expect(r.text).toMatch(/refused:/);
      expect(fs.readdirSync(r.tmpdir)).toEqual([]);
    }
  });

  it('rollback re-applies the recorded lists — empty lists are deny-all again', async () => {
    const dir = tmp();
    const stateFile = path.join(dir, 'state.json');
    fs.writeFileSync(stateFile, JSON.stringify({ ref: REF, previous: { dbAllowedCidrs: [], dbAllowedCidrsV6: [] }, applied: { dbAllowedCidrs: ['203.0.113.7/32'], dbAllowedCidrsV6: [] } }));
    const r = await exec(['rollback', '--state', stateFile], { initial: { dbAllowedCidrs: ['203.0.113.7/32'], dbAllowedCidrsV6: [] } });
    expect(r.code).toBe(0);
    expect(r.calls.map((c) => c.method)).toEqual(['GET', 'POST', 'GET']);
    expect(r.calls[1].body).toEqual({ dbAllowedCidrs: [], dbAllowedCidrsV6: [] });
    expect(r.text).toContain('-1 203.0.113.7/32');
    expect(r.text).toContain('after: DENY-ALL');
  });

  it('rollback refuses a state file that would widen the database, or belongs to another project', async () => {
    const dir = tmp();
    const wide = path.join(dir, 'wide.json');
    fs.writeFileSync(wide, JSON.stringify({ ref: REF, previous: { dbAllowedCidrs: ['0.0.0.0/0'], dbAllowedCidrsV6: [] } }));
    let r = await exec(['rollback', '--state', wide]);
    expect(r.code).toBe(2);
    expect(r.calls).toHaveLength(0);
    const other = path.join(dir, 'other.json');
    fs.writeFileSync(other, JSON.stringify({ ref: 'zzzzzzzzzzzzzzzzzzzz', previous: { dbAllowedCidrs: [], dbAllowedCidrsV6: [] } }));
    r = await exec(['rollback', '--state', other]);
    expect(r.code).toBe(2);
    expect(r.text).toContain('recorded for project zzzzzzzzzzzzzzzzzzzz');
    r = await exec(['rollback']);
    expect(r.code).toBe(2);
    expect(r.text).toContain('rollback needs --state');
  });

  it('reads the token from the repository .mcp.json when the environment has none, and refuses to run without one', async () => {
    const repoRoot = tmp();
    fs.writeFileSync(path.join(repoRoot, '.mcp.json'), JSON.stringify({ mcpServers: { supabase: { env: { SUPABASE_ACCESS_TOKEN: TOKEN } } } }));
    let r = await exec(['get'], { env: {}, repoRoot });
    expect(r.code).toBe(0);
    expect(r.calls[0].headers.authorization).toBe(`Bearer ${TOKEN}`);
    r = await exec(['get'], { env: {}, repoRoot: tmp() });
    expect(r.code).toBe(2);
    expect(r.calls).toHaveLength(0);
    expect(r.text).toContain('no SUPABASE_ACCESS_TOKEN');
  });

  it('reports an API failure without the token and exits 1', async () => {
    const r = await exec(['apply', '--allow', '203.0.113.7/32'], { status: 500 });
    expect(r.code).toBe(1);
    expect(r.text).toContain('failed: GET /v1/projects/aqntoiismiwfjnknjhyk/network-restrictions answered 500');
  });

  it('rejects unknown commands and options with usage', async () => {
    let r = await exec(['destroy']);
    expect(r.code).toBe(2);
    expect(r.text).toContain('unknown command destroy');
    r = await exec(['apply', '--force']);
    expect(r.code).toBe(2);
    expect(r.text).toContain('unknown option --force');
    r = await exec(['get', '--ref', 'short']);
    expect(r.code).toBe(2);
  });
});
