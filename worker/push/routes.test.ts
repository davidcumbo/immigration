import { describe, expect, it } from 'vitest';
import { handlePushForget, handlePushRegister, parseForget, parseRegistration, type PushRouteDeps } from './routes';

const TOKEN = 'dGhpcy1pcy1hLXZhbGlkLWxvb2tpbmctZmNtLXRva2Vu:APA91bFakeToken-abc_123';

function deps(overrides: Partial<PushRouteDeps> = {}): PushRouteDeps & { calls: Array<{ fn: string; args: Record<string, unknown>; token: string }> } {
  const calls: Array<{ fn: string; args: Record<string, unknown>; token: string }> = [];
  return {
    calls,
    getBearerToken: (request) => request.headers.get('Authorization')?.replace('Bearer ', '') ?? null,
    getUserId: async (token) => (token === 'good' ? 'user-1' : null),
    readBoundedJson: async (request) => request.json(),
    callUserRpc: async (fn, args, token) => {
      calls.push({ fn, args, token });
      return { ok: true, status: 200, data: null };
    },
    allowRateLimit: async () => true,
    json: (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...extra } }),
    ...overrides,
  };
}

function post(path: string, body: unknown, token: string | null = 'good'): Request {
  return new Request(`https://immitrip.com${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}

describe('parseRegistration', () => {
  it('accepts a device token, a platform and a short version', () => {
    expect(parseRegistration({ token: TOKEN, platform: 'ios', app_version: '1.0.0' })).toEqual({ token: TOKEN, platform: 'ios', app_version: '1.0.0' });
    expect(parseRegistration({ token: TOKEN, platform: 'android' })).toEqual({ token: TOKEN, platform: 'android', app_version: '' });
  });

  it('refuses everything else', () => {
    expect(parseRegistration({ token: 'short', platform: 'ios' })).toBeNull();
    expect(parseRegistration({ token: `${TOKEN} with space`, platform: 'ios' })).toBeNull();
    expect(parseRegistration({ token: 'a'.repeat(5000), platform: 'ios' })).toBeNull();
    expect(parseRegistration({ token: TOKEN, platform: 'web' })).toBeNull();
    expect(parseRegistration({ token: TOKEN, platform: 'ios', app_version: 'x'.repeat(40) })).toBeNull();
    expect(parseRegistration({ token: TOKEN, platform: 'ios', app_version: 12 })).toBeNull();
    expect(parseRegistration([TOKEN])).toBeNull();
    expect(parseRegistration(null)).toBeNull();
    expect(parseForget({ token: 'nope' })).toBeNull();
    expect(parseForget({ token: TOKEN })).toEqual({ token: TOKEN });
  });
});

describe('handlePushRegister', () => {
  it('registers the device as the member, through the member\'s own token', async () => {
    const d = deps();
    const response = await handlePushRegister(post('/api/push/register', { token: TOKEN, platform: 'ios', app_version: '1.0.0' }), d);
    expect(response.status).toBe(200);
    expect(d.calls).toEqual([{ fn: 'push_register_device', args: { p_token: TOKEN, p_platform: 'ios', p_app_version: '1.0.0' }, token: 'good' }]);
  });

  it('needs a session, a valid body and a quiet account', async () => {
    expect((await handlePushRegister(post('/api/push/register', { token: TOKEN, platform: 'ios' }, null), deps())).status).toBe(401);
    expect((await handlePushRegister(post('/api/push/register', { token: TOKEN, platform: 'ios' }, 'bad'), deps())).status).toBe(401);
    expect((await handlePushRegister(post('/api/push/register', { token: 'x', platform: 'ios' }), deps())).status).toBe(400);
    const limited = deps({ allowRateLimit: async () => false });
    const response = await handlePushRegister(post('/api/push/register', { token: TOKEN, platform: 'ios' }), limited);
    expect(response.status).toBe(429);
    expect(limited.calls).toEqual([]);
  });

  it('says the feature is off while the database function is missing, and unavailable on any other failure', async () => {
    const missing = deps({ callUserRpc: async () => ({ ok: false, status: 404, data: { code: 'PGRST202' } }) });
    const off = await handlePushRegister(post('/api/push/register', { token: TOKEN, platform: 'android' }), missing);
    expect(off.status).toBe(404);
    expect(await off.json()).toMatchObject({ code: 'PUSH_OFF' });
    const broken = deps({ callUserRpc: async () => ({ ok: false, status: 500, data: {} }) });
    expect((await handlePushRegister(post('/api/push/register', { token: TOKEN, platform: 'android' }), broken)).status).toBe(503);
  });

  it('bounds the body', async () => {
    const d = deps({ readBoundedJson: async () => { throw new RangeError('too large'); } });
    expect((await handlePushRegister(post('/api/push/register', {}), d)).status).toBe(413);
  });
});

describe('handlePushForget', () => {
  it('forgets the device as the member', async () => {
    const d = deps();
    expect((await handlePushForget(post('/api/push/forget', { token: TOKEN }), d)).status).toBe(200);
    expect(d.calls).toEqual([{ fn: 'push_forget_device', args: { p_token: TOKEN }, token: 'good' }]);
    expect((await handlePushForget(post('/api/push/forget', { token: 'x' }), deps())).status).toBe(400);
  });
});
