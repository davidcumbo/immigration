import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleBusinessRequest, type BusinessDeps, type BusinessEnv } from './api';
import { BUSINESS_SESSION_COOKIE, businessSessionCodec as codec } from './session';
import { paymentsHarness } from '../billing/payments/testkit';
import { TRANSFER_REFERENCE_MAX_LENGTH } from '../../src/lib/paymentReferences';

/**
 * The bank-transfer evidence routes of business.immitrip.com (worker/business/api.ts → worker/transferEvidence.ts): every
 * write behind the session cookie and the CSRF token, the photo behind a same-origin session, the staff RPCs made with
 * the member's own token, and a staff batch of 200 references of the longest length accepted whole.
 */
const SECRET = 'business-test-signing-secret-0123456789';
const USER = '11111111-1111-4111-8111-111111111111';
const EVIDENCE = 'c4f6b4d0-3333-4a33-7777-abcdefabcdef';
const BUSINESS = 'https://business.immitrip.com';
const KEY = `private/transfer-evidence/${USER}/${EVIDENCE}.webp`;

afterEach(() => vi.unstubAllGlobals());

function makeEnv(): BusinessEnv & { deletes: string[] } {
  const deletes: string[] = [];
  return {
    SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon-key', SUPABASE_SERVICE_ROLE_KEY: 'service-key', SIGNING_SECRET: SECRET,
    MEDIA: {
      put: async () => null,
      delete: async (key: string) => { deletes.push(key); },
      get: async () => ({ body: new Response('webp').body, httpMetadata: { contentType: 'image/webp' } }),
    } as unknown as R2Bucket,
    deletes,
  };
}

function makeDeps(): BusinessDeps & { limits: string[] } {
  const limits: string[] = [];
  return {
    securityHeaders: { 'X-Content-Type-Options': 'nosniff' },
    getUserId: async (token) => (token === 'biz-access' ? USER : null),
    getBearerToken: () => null,
    allowRateLimit: async (key, kind) => { limits.push(`${kind}:${key}`); return true; },
    readBoundedJson: async (request, maxBytes) => {
      const text = await request.text();
      if (new TextEncoder().encode(text).byteLength > maxBytes) throw new RangeError('too large');
      return JSON.parse(text);
    },
    readBoundedBody: async (request) => new Uint8Array(await request.arrayBuffer()),
    payments: paymentsHarness().deps,
    limits,
  };
}

async function session() {
  const s = codec.create(USER, 'biz-access', 'biz-refresh', Math.floor(Date.now() / 1000) + 3600);
  return { cookie: `${BUSINESS_SESSION_COOKIE}=${await codec.seal(s, SECRET)}`, csrf: await codec.csrfTokenFor(s, SECRET) };
}

function stubRpc(answers: Record<string, unknown>) {
  const calls: Array<{ fn: string; auth: string | null; body: unknown }> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const fn = String(input).split('/rest/v1/rpc/')[1];
    calls.push({ fn, auth: new Headers(init?.headers).get('Authorization'), body: JSON.parse(String(init?.body ?? '{}')) });
    return Response.json(answers[fn] ?? null);
  }));
  return calls;
}

const call = (request: Request, env = makeEnv(), deps = makeDeps()) => handleBusinessRequest(request, new URL(request.url), env, deps);
const evidenceForm = () => {
  const form = new FormData();
  form.set('purpose', 'HB');
  form.set('latitude', '38.7223');
  form.set('longitude', '-9.1393');
  return form;
};
const headers = (cookie: string, csrf?: string, extra: Record<string, string> = {}) => ({
  Origin: BUSINESS, 'Sec-Fetch-Site': 'same-origin', Cookie: cookie, ...(csrf ? { 'X-CSRF-Token': csrf } : {}), ...extra,
});

describe('business.immitrip.com — the bank-transfer evidence routes', () => {
  it('records only with the session cookie AND the CSRF token, in the evidence rate class', async () => {
    const { cookie, csrf } = await session();
    const calls = stubRpc({ transfer_evidence_record: { id: EVIDENCE } });
    const deps = makeDeps();
    expect((await call(new Request(`${BUSINESS}/api/biz/transfer-evidence`, { method: 'POST', headers: headers(cookie), body: evidenceForm() }), makeEnv(), deps))?.status).toBe(403);
    expect(calls).toEqual([]);
    expect((await call(new Request(`${BUSINESS}/api/biz/transfer-evidence`, { method: 'POST', headers: headers(cookie, csrf), body: evidenceForm() }), makeEnv(), deps))?.status).toBe(200);
    expect(deps.limits).toContain(`business-evidence:${USER}`);
    expect(calls.map((c) => [c.fn, c.auth])).toEqual([['transfer_evidence_record', 'Bearer service-key']]);
    expect(calls[0].body).toMatchObject({ p_user_id: USER, p_purpose: 'HB' });
  });

  it('streams a selfie only to a same-origin session, deciding with the staff member\'s own token', async () => {
    const { cookie } = await session();
    const calls = stubRpc({ transfer_evidence_photo_key: KEY });
    expect((await call(new Request(`${BUSINESS}/api/biz/transfer-evidence/photo?id=${EVIDENCE}`, { headers: { Cookie: cookie, 'Sec-Fetch-Site': 'cross-site' } })))?.status).toBe(403);
    expect((await call(new Request(`${BUSINESS}/api/biz/transfer-evidence/photo?id=${EVIDENCE}`, { headers: { 'Sec-Fetch-Site': 'same-origin' } })))?.status).toBe(401);
    expect(calls).toEqual([]);
    const ok = await call(new Request(`${BUSINESS}/api/biz/transfer-evidence/photo?id=${EVIDENCE}`, { headers: { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' } }));
    expect(ok?.status).toBe(200);
    expect(ok?.headers.get('Content-Type')).toBe('image/webp');
    expect(calls).toEqual([{ fn: 'transfer_evidence_photo_key', auth: 'Bearer biz-access', body: { p_evidence_id: EVIDENCE } }]);
  });

  it('deletes a selfie only with the CSRF token, through the staff member\'s own token, then removes the object', async () => {
    const { cookie, csrf } = await session();
    const calls = stubRpc({ transfer_evidence_delete_photo: KEY, transfer_evidence_forget_keys: 1 });
    const env = makeEnv();
    const body = JSON.stringify({ id: EVIDENCE });
    expect((await call(new Request(`${BUSINESS}/api/biz/transfer-evidence/photo/delete`, { method: 'POST', headers: headers(cookie, undefined, { 'Content-Type': 'application/json' }), body }), env))?.status).toBe(403);
    expect((await call(new Request(`${BUSINESS}/api/biz/transfer-evidence/photo/delete`, { method: 'POST', headers: headers(cookie, csrf, { 'Content-Type': 'application/json' }), body }), env))?.status).toBe(200);
    expect(env.deletes).toEqual([KEY]);
    expect(calls.map((c) => [c.fn, c.auth])).toEqual([['transfer_evidence_delete_photo', 'Bearer biz-access'], ['transfer_evidence_forget_keys', 'Bearer service-key']]);
  });

  it('accepts a staff batch of 200 references of the longest length (a complete name and the stamp), whole', async () => {
    const { cookie, csrf } = await session();
    const calls = stubRpc({ business_admin_transfer_evidence: [] });
    const reference = ('HB-7F3K2Q-' + 'ABCDEFGHIJ-'.repeat(9) + 'ANA-20261106153045S088383E0132344').slice(0, TRANSFER_REFERENCE_MAX_LENGTH);
    expect(reference).toHaveLength(140);
    const references = Array.from({ length: 200 }, () => reference);
    expect(new TextEncoder().encode(JSON.stringify({ p_references: references })).byteLength).toBeGreaterThan(16 * 1024);
    const response = await call(new Request(`${BUSINESS}/api/biz/rpc/business_admin_transfer_evidence`, {
      method: 'POST', headers: headers(cookie, csrf, { 'Content-Type': 'application/json' }), body: JSON.stringify({ p_references: references }),
    }));
    expect(response?.status).toBe(200);
    expect(calls).toEqual([{ fn: 'business_admin_transfer_evidence', auth: 'Bearer biz-access', body: { p_references: references } }]);
  });
});
