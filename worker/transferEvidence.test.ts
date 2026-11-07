import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';
import { measureImage } from './imageProfile';
import { purgeTransferEvidence, recordTransferEvidence, TRANSFER_EVIDENCE_FOLDER, TRANSFER_EVIDENCE_PURPOSES } from './transferEvidence';
import { TRANSFER_REFERENCE_MAX_LENGTH } from '../src/lib/paymentReferences';
import { FOLD_CRON } from './events/fold';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Bank-transfer evidence (worker/transferEvidence.ts), exercised through immitrip.com's routes end to end and through
 * the shared module the Ads and Business gateways call. What is under test: the selfie is stored by what its bytes
 * MEASURE (AGENTS.md "Media Uploads") under the member's own private key; the member always comes from the verified
 * session; nothing unrecorded stays in the bucket; staff get a selfie only when the database says so; retention and
 * deletion remove the objects.
 */
const USER_ID = 'a2f6b4d0-1111-4a11-9999-abcdefabcdef';
const OTHER_ID = 'b3f6b4d0-2222-4a22-8888-abcdefabcdef';
const EVIDENCE_ID = 'c4f6b4d0-3333-4a33-7777-abcdefabcdef';
const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const TOKEN = `${part({ alg: 'ES256', kid: 'legacy-test', typ: 'JWT' })}.${part({ sub: USER_ID, exp: 4_102_444_800 })}.AA`;

const be16 = (n: number) => [(n >> 8) & 255, n & 255];
const le24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
const text = (value: string) => Array.from(value, (c) => c.charCodeAt(0));
function jpeg(width: number, height: number) {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...be16(4), 0, 0, 0xff, 0xc0, ...be16(11), 8, ...be16(height), ...be16(width), 3, 0, 0, 0]);
}
function webp(width: number, height: number) {
  return new Uint8Array([...text('RIFF'), 0, 0, 0, 0, ...text('WEBP'), ...text('VP8X'), 10, 0, 0, 0, 0, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)]);
}
const gif = () => new Uint8Array([...text('GIF89a'), 0x40, 0x01, 0xf0, 0x00, 0, 0, 0]);

interface Stored { key: string; bytes: Uint8Array; contentType: string | undefined }
interface RpcCall { fn: string; body: Record<string, unknown>; auth: string | null }

function makeEnv(options: { images?: 'ok' | 'fail' | 'none'; serviceKey?: boolean; object?: { contentType: string } | null } = {}) {
  const stored: Stored[] = [];
  const deleted: string[] = [];
  const transform = vi.fn(() => ({
    output: async () => {
      if (options.images === 'fail') throw new Error('9402');
      return { response: () => new Response(webp(1600, 1200)) };
    },
  }));
  const env: any = {
    SUPABASE_URL: 'https://db.test',
    SUPABASE_ANON_KEY: 'anon',
    SIGNING_SECRET: 'test-secret-123',
    MEDIA: {
      put: async (key: string, body: ReadableStream | Uint8Array, opts: { httpMetadata?: { contentType?: string } }) => {
        const bytes = body instanceof Uint8Array ? body : new Uint8Array(await new Response(body).arrayBuffer());
        stored.push({ key, bytes, contentType: opts?.httpMetadata?.contentType });
        return null;
      },
      get: async () => (options.object === null ? null : {
        body: new Response(jpeg(720, 720)).body,
        httpMetadata: { contentType: options.object?.contentType ?? 'image/jpeg' },
      }),
      delete: async (key: string) => { deleted.push(key); },
    },
    RATE_LIMITER: {
      idFromName: (name: string) => name,
      get: () => ({ fetch: async () => Response.json({ allowed: true }) }),
    },
  };
  if (options.serviceKey !== false) env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
  if (options.images !== 'none' && options.images !== undefined) env.IMAGES = { input: () => ({ transform }) };
  return { env, stored, deleted, transform };
}

/** Supabase as these routes see it: Auth answers the member, each RPC answers what the case says. */
function stubSupabase(answers: Record<string, { status?: number; body: unknown }> = {}) {
  const calls: RpcCall[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/auth/v1/user')) return Response.json({ id: USER_ID });
    const fn = url.split('/rest/v1/rpc/')[1];
    if (fn) {
      calls.push({ fn, body: JSON.parse(String(init?.body ?? '{}')), auth: new Headers(init?.headers).get('Authorization') });
      const answer = answers[fn] ?? { body: { id: EVIDENCE_ID } };
      return Response.json(answer.body, { status: answer.status ?? 200 });
    }
    throw new Error(`unexpected ${url}`);
  }));
  return calls;
}

function evidenceForm(fields: Record<string, string>, photo?: { bytes: Uint8Array; type: string; name: string }) {
  const form = new FormData();
  if (photo) form.set('file', new File([photo.bytes], photo.name, { type: photo.type }));
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
}
const post = (form: FormData) => new Request('https://immitrip.com/api/transfer-evidence', {
  method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'User-Agent': 'Mozilla/5.0 test' }, body: form,
});
const send = (request: Request, env: unknown) => worker.fetch(request, env as any, { waitUntil: vi.fn() } as any);
const LOCATION = { latitude: '-8.838333', longitude: '13.234444', accuracy: '12.5', located_at: new Date().toISOString() };

afterEach(() => vi.unstubAllGlobals());

describe('POST /api/transfer-evidence — the member records the location and the selfie', () => {
  it('stores an in-profile selfie as sent, under the member\'s own private key, and records it as service_role', async () => {
    const calls = stubSupabase();
    const { env, stored, transform } = makeEnv({ images: 'ok' });
    const selfie = jpeg(720, 720);
    const response = await send(post(evidenceForm({ purpose: 'HK', photo_taken_at: new Date().toISOString(), ...LOCATION, user_id: OTHER_ID },
      { bytes: selfie, type: 'image/jpeg', name: 'selfie.jpg' })), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { id: EVIDENCE_ID, has_photo: true, has_location: true } });
    expect(stored).toHaveLength(1);
    expect(stored[0].key).toMatch(new RegExp(`^private/transfer-evidence/${USER_ID}/[0-9a-f-]{36}\\.jpg$`));
    expect(Array.from(stored[0].bytes)).toEqual(Array.from(selfie));
    expect(transform).not.toHaveBeenCalled();
    const record = calls.find((call) => call.fn === 'transfer_evidence_record')!;
    // The member is the session's, never a form field; the service key, never the member's token.
    expect(record.auth).toBe('Bearer service-key');
    expect(record.body).toMatchObject({ p_user_id: USER_ID, p_purpose: 'HK', p_photo_key: stored[0].key, p_latitude: -8.838333, p_longitude: 13.234444, p_accuracy_m: 12.5, p_user_agent: 'Mozilla/5.0 test' });
  });

  it('re-encodes a raw camera photo on the server and stores THAT', async () => {
    stubSupabase();
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(post(evidenceForm({ purpose: 'HP' }, { bytes: jpeg(4032, 3024), type: 'image/jpeg', name: 'IMG.jpg' })), env);
    expect(response.status).toBe(200);
    expect(stored).toHaveLength(1);
    expect(stored[0].key).toMatch(/\.webp$/);
    expect(measureImage(stored[0].bytes)).toEqual({ format: 'webp', width: 1600, height: 1200 });
  });

  it('refuses a selfie it cannot re-encode, an animation or a fake image — and stores nothing', async () => {
    for (const [photo, images] of [
      [{ bytes: jpeg(4032, 3024), type: 'image/jpeg', name: 'big.jpg' }, 'none'],
      [{ bytes: jpeg(4032, 3024), type: 'image/jpeg', name: 'big.jpg' }, 'fail'],
      [{ bytes: gif(), type: 'image/gif', name: 'x.gif' }, 'ok'],
      [{ bytes: new Uint8Array([...text('<svg onload=alert(1)>')]), type: 'image/jpeg', name: 'x.jpg' }, 'ok'],
    ] as const) {
      const calls = stubSupabase();
      const { env, stored } = makeEnv({ images });
      const response = await send(post(evidenceForm({ purpose: 'HT' }, photo)), env);
      expect(response.status, photo.name).toBe(415);
      expect(stored).toEqual([]);
      expect(calls.some((call) => call.fn === 'transfer_evidence_record')).toBe(false);
    }
  });

  it('records a location without a selfie (the member refused the camera)', async () => {
    const calls = stubSupabase();
    const { env, stored } = makeEnv();
    const response = await send(post(evidenceForm({ purpose: 'HP', ...LOCATION })), env);
    expect(response.status).toBe(200);
    expect(stored).toEqual([]);
    expect(calls.find((call) => call.fn === 'transfer_evidence_record')!.body).toMatchObject({ p_photo_key: null, p_photo_taken_at: null });
  });

  it('refuses another product\'s purpose, a half location, a location out of range, or nothing at all', async () => {
    for (const fields of [
      { purpose: 'HA', ...LOCATION }, { purpose: 'HB', ...LOCATION }, { purpose: 'XX', ...LOCATION },
      { purpose: 'HP', latitude: '10' }, { purpose: 'HP', latitude: '91', longitude: '1' }, { purpose: 'HP', latitude: 'abc', longitude: '1' },
      { purpose: 'HP' },
    ]) {
      const calls = stubSupabase();
      const { env } = makeEnv();
      const response = await send(post(evidenceForm(fields)), env);
      expect(response.status, JSON.stringify(fields)).toBe(400);
      expect(calls.some((call) => call.fn === 'transfer_evidence_record')).toBe(false);
    }
  });

  it('takes the stored selfie back out when the database refuses the record', async () => {
    stubSupabase({ transfer_evidence_record: { status: 400, body: { code: '54000', message: 'transfer evidence: too many records' } } });
    const { env, stored, deleted } = makeEnv();
    const response = await send(post(evidenceForm({ purpose: 'HK' }, { bytes: jpeg(720, 720), type: 'image/jpeg', name: 's.jpg' })), env);
    expect(response.status).toBe(429);
    expect(deleted).toEqual([stored[0].key]);
  });

  it('keeps the stored selfie when the record call gets no answer (it may have been written), and says so', async () => {
    for (const outcome of ['timeout', 'gateway'] as const) {
      vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/auth/v1/user')) return Response.json({ id: USER_ID });
        if (url.includes('/rpc/transfer_evidence_record')) {
          if (outcome === 'timeout') throw new DOMException('The operation timed out.', 'TimeoutError');
          return new Response('<html>bad gateway</html>', { status: 502 });
        }
        throw new Error(`unexpected ${url}`);
      }));
      const { env, stored, deleted } = makeEnv();
      const response = await send(post(evidenceForm({ purpose: 'HK' }, { bytes: jpeg(720, 720), type: 'image/jpeg', name: 's.jpg' })), env);
      expect(response.status, outcome).toBeGreaterThanOrEqual(500);
      expect(stored, outcome).toHaveLength(1);
      expect(deleted, outcome).toEqual([]);
    }
  });

  it('needs a session', async () => {
    stubSupabase();
    const { env, stored } = makeEnv();
    const response = await send(new Request('https://immitrip.com/api/transfer-evidence', { method: 'POST', body: evidenceForm({ purpose: 'HP', ...LOCATION }) }), env);
    expect(response.status).toBe(401);
    expect(stored).toEqual([]);
  });
});

describe('the staff side — the database decides, with the staff member\'s own token', () => {
  const staff = (path: string, init: RequestInit = {}) => new Request(`https://immitrip.com${path}`, {
    ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  const KEY = `private/transfer-evidence/${OTHER_ID}/${EVIDENCE_ID}.jpg`;

  it('streams a selfie the database hands over: never cached, never sniffed, sandboxed', async () => {
    const calls = stubSupabase({ transfer_evidence_photo_key: { body: KEY } });
    const { env } = makeEnv();
    const response = await send(staff(`/api/transfer-evidence/photo?id=${EVIDENCE_ID}`), env);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/jpeg');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('Content-Security-Policy')).toBe("sandbox; default-src 'none'");
    expect(calls[0]).toMatchObject({ fn: 'transfer_evidence_photo_key', body: { p_evidence_id: EVIDENCE_ID }, auth: `Bearer ${TOKEN}` });
  });

  it('serves nothing the database refuses, a key outside the folder, or an object of another type', async () => {
    for (const [answer, object, status] of [
      [{ status: 400, body: { code: '42501', message: 'Não autorizado.' } }, undefined, 403],
      [{ body: 'private/journey/x/y.pdf' }, undefined, 404],
      [{ body: KEY }, { contentType: 'text/html' }, 404],
      [{ body: KEY }, null, 404],
    ] as const) {
      stubSupabase({ transfer_evidence_photo_key: answer });
      const { env } = makeEnv({ object });
      const response = await send(staff(`/api/transfer-evidence/photo?id=${EVIDENCE_ID}`), env);
      expect(response.status).toBe(status);
    }
    stubSupabase();
    expect((await send(staff('/api/transfer-evidence/photo?id=../../etc'), makeEnv().env)).status).toBe(400);
  });

  it('deletes a selfie: the database marks it, the object goes, the key is forgotten', async () => {
    const calls = stubSupabase({ transfer_evidence_delete_photo: { body: KEY }, transfer_evidence_forget_keys: { body: 1 } });
    const { env, deleted } = makeEnv();
    const response = await send(staff('/api/transfer-evidence/photo/delete', { method: 'POST', body: JSON.stringify({ id: EVIDENCE_ID }) }), env);
    expect(response.status).toBe(200);
    expect(deleted).toEqual([KEY]);
    expect(calls.map((call) => [call.fn, call.auth])).toEqual([
      ['transfer_evidence_delete_photo', `Bearer ${TOKEN}`],
      ['transfer_evidence_forget_keys', 'Bearer service-key'],
    ]);
  });

  it('lists the evidence of the references a queue shows, through the database\'s staff check', async () => {
    const calls = stubSupabase({ transfer_evidence_staff_list: { body: [{ id: EVIDENCE_ID, reference: 'HK-7F3K2Q-ANA-20261106153045' }] } });
    const { env } = makeEnv();
    const response = await send(staff('/api/transfer-evidence/staff', { method: 'POST', body: JSON.stringify({ references: ['HK-7F3K2Q-ANA-20261106153045'] }) }), env);
    expect(response.status).toBe(200);
    expect(calls[0]).toMatchObject({ fn: 'transfer_evidence_staff_list', auth: `Bearer ${TOKEN}` });
    const member = stubSupabase({ transfer_evidence_for_member: { body: [] } });
    const page = await send(staff('/api/transfer-evidence/staff', { method: 'POST', body: JSON.stringify({ user_id: OTHER_ID }) }), env);
    expect(page.status).toBe(200);
    expect(member[0]).toMatchObject({ fn: 'transfer_evidence_for_member', body: { p_user_id: OTHER_ID }, auth: `Bearer ${TOKEN}` });
    expect((await send(staff('/api/transfer-evidence/staff', { method: 'POST', body: JSON.stringify({ user_id: 'x' }) }), env)).status).toBe(400);
    // A reference may be as long as a bank's remittance field (140: a complete name and the stamp); one longer is refused.
    const long = ('HK-7F3K2Q-' + 'ABCDEFGHIJ-'.repeat(9) + 'ANA-20261106153045S088383E0132344').slice(0, TRANSFER_REFERENCE_MAX_LENGTH);
    expect(long).toHaveLength(140);
    expect((await send(staff('/api/transfer-evidence/staff', { method: 'POST', body: JSON.stringify({ references: [long] }) }), env)).status).toBe(200);
    expect((await send(staff('/api/transfer-evidence/staff', { method: 'POST', body: JSON.stringify({ references: ['H'.repeat(141)] }) }), env)).status).toBe(400);
    // A whole queue of the longest references (28.6 KB) goes through the real body reader in one request.
    const batch = await send(staff('/api/transfer-evidence/staff', { method: 'POST', body: JSON.stringify({ references: Array(200).fill(long) }) }), env);
    expect(batch.status).toBe(200);
    const tooMany = await send(staff('/api/transfer-evidence/staff', { method: 'POST', body: JSON.stringify({ references: Array(201).fill('HK-X-000000') }) }), env);
    expect(tooMany.status).toBe(400);
  });

  // The staff console shows every product's queue (the owner, 2026-11-07).
  const BIZ_REF = 'HB-5C8CC3-JEREMIAS-JR-20261107123245';
  const ADS_REF = 'HA-7F3K2Q-ANA-20261107123245';
  const POST = (path: string, body: unknown) => staff(path, { method: 'POST', body: JSON.stringify(body) });

  it('reads the evidence of Business and Ads references through each product\'s own staff function, with the caller\'s token', async () => {
    const calls = stubSupabase({
      transfer_evidence_staff_list: { body: [{ id: EVIDENCE_ID, reference: 'HK-7F3K2Q-ANA-20261106153045' }] },
      business_admin_transfer_evidence: { body: [{ id: OTHER_ID, reference: BIZ_REF }] },
      ads_admin_transfer_evidence: { body: [{ id: EVIDENCE_ID, reference: ADS_REF }] },
    });
    const response = await send(POST('/api/transfer-evidence/staff', { references: ['HK-7F3K2Q-ANA-20261106153045', BIZ_REF, 'hc-1-x-1', ADS_REF] }), makeEnv().env);
    expect(response.status).toBe(200);
    expect(((await response.json()) as { data: Array<{ reference: string }> }).data.map((item) => item.reference).sort()).toEqual([ADS_REF, BIZ_REF, 'HK-7F3K2Q-ANA-20261106153045']);
    expect(calls.map((call) => [call.fn, call.body.p_references, call.auth])).toEqual([
      ['transfer_evidence_staff_list', ['HK-7F3K2Q-ANA-20261106153045'], `Bearer ${TOKEN}`],
      ['business_admin_transfer_evidence', [BIZ_REF, 'hc-1-x-1'], `Bearer ${TOKEN}`],
      ['ads_admin_transfer_evidence', [ADS_REF], `Bearer ${TOKEN}`],
    ]);
  });

  it('a product the caller is not staff of just has no evidence; nothing readable at all is a refusal', async () => {
    const denied = { status: 400, body: { code: '42501', message: 'no' } };
    stubSupabase({ transfer_evidence_staff_list: denied, business_admin_transfer_evidence: { body: [{ id: OTHER_ID, reference: BIZ_REF }] }, ads_admin_transfer_evidence: denied });
    const mixed = await send(POST('/api/transfer-evidence/staff', { references: ['HK-7F3K2Q-ANA-20261106153045', BIZ_REF, ADS_REF] }), makeEnv().env);
    expect(mixed.status).toBe(200);
    expect(((await mixed.json()) as { data: unknown[] }).data).toHaveLength(1);
    stubSupabase({ business_admin_transfer_evidence: denied });
    expect((await send(POST('/api/transfer-evidence/staff', { references: [BIZ_REF] }), makeEnv().env)).status).toBe(403);
  });

  it('lists the Business plan and credit requests and the Ads deposits, each product\'s own function with the caller\'s token', async () => {
    const calls = stubSupabase({
      business_admin_plans: { body: { requests: [{ id: EVIDENCE_ID, reference: BIZ_REF }], plans: [] } },
      business_admin_panfilo: { body: { requests: [{ id: OTHER_ID, reference: 'HC-1-X-1' }] } },
      ads_admin_list_manual_deposits: { body: { items: [{ id: EVIDENCE_ID, reference: ADS_REF }], pending_total: 1 } },
    });
    const response = await send(POST('/api/transfer-evidence/product-queues', {}), makeEnv().env);
    expect(response.status).toBe(200);
    const data = ((await response.json()) as { data: { business_plans: unknown[]; business_credits: unknown[]; ads_deposits: unknown[] } }).data;
    expect([data.business_plans.length, data.business_credits.length, data.ads_deposits.length]).toEqual([1, 1, 1]);
    expect(calls.map((call) => [call.fn, call.auth])).toEqual([
      ['business_admin_plans', `Bearer ${TOKEN}`], ['business_admin_panfilo', `Bearer ${TOKEN}`], ['ads_admin_list_manual_deposits', `Bearer ${TOKEN}`],
    ]);
    expect(calls[2].body).toEqual({ p_status: 'PENDING', p_limit: 100 });
    const denied = { status: 400, body: { code: '42501', message: 'no' } };
    stubSupabase({ business_admin_plans: denied, business_admin_panfilo: denied, ads_admin_list_manual_deposits: { body: { items: [], pending_total: 0 } } });
    expect((await send(POST('/api/transfer-evidence/product-queues', {}), makeEnv().env)).status).toBe(200);
    stubSupabase({ business_admin_plans: denied, business_admin_panfilo: denied, ads_admin_list_manual_deposits: denied });
    expect((await send(POST('/api/transfer-evidence/product-queues', {}), makeEnv().env)).status).toBe(403);
  });

  it('decides a request through the product\'s own function: a note when refusing, only a refusal for an Ads deposit, nothing else', async () => {
    const calls = stubSupabase({ business_admin_review_plan_request: { body: { ok: true } }, business_admin_review_credit_request: { body: { ok: true } }, ads_admin_reject_manual_deposit: { body: { ok: true } } });
    const { env } = makeEnv();
    expect((await send(POST('/api/transfer-evidence/product-decide', { kind: 'business_plan', id: EVIDENCE_ID, approve: true }), env)).status).toBe(200);
    expect((await send(POST('/api/transfer-evidence/product-decide', { kind: 'business_credit', id: EVIDENCE_ID, approve: false, note: ' Não recebida ' }), env)).status).toBe(200);
    expect((await send(POST('/api/transfer-evidence/product-decide', { kind: 'ads_deposit', id: EVIDENCE_ID, approve: false, note: 'Valor errado' }), env)).status).toBe(200);
    expect(calls.map((call) => [call.fn, call.body, call.auth])).toEqual([
      ['business_admin_review_plan_request', { p_request_id: EVIDENCE_ID, p_approve: true, p_note: null }, `Bearer ${TOKEN}`],
      ['business_admin_review_credit_request', { p_request_id: EVIDENCE_ID, p_approve: false, p_note: 'Não recebida' }, `Bearer ${TOKEN}`],
      ['ads_admin_reject_manual_deposit', { p_deposit_id: EVIDENCE_ID, p_note: 'Valor errado' }, `Bearer ${TOKEN}`],
    ]);
    const before = calls.length;
    for (const bad of [
      { kind: 'business_plan', id: EVIDENCE_ID, approve: false },
      { kind: 'business_plan', id: EVIDENCE_ID, approve: false, note: '   ' },
      { kind: 'ads_deposit', id: EVIDENCE_ID, approve: true, note: 'x' },
      { kind: 'ads_deposit', id: EVIDENCE_ID, approve: false },
      { kind: 'business_plan', id: 'x', approve: true },
      { kind: 'business_plan', id: EVIDENCE_ID, approve: 'yes' },
      { kind: 'ads_confirm', id: EVIDENCE_ID, approve: true },
      { kind: '__proto__', id: EVIDENCE_ID, approve: true },
      { kind: 'business_plan', id: EVIDENCE_ID, approve: true, note: 'x'.repeat(501) },
    ]) {
      expect((await send(POST('/api/transfer-evidence/product-decide', bad), env)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(calls.length).toBe(before);
    stubSupabase({ business_admin_review_plan_request: { status: 400, body: { code: '42501', message: 'no' } } });
    expect((await send(POST('/api/transfer-evidence/product-decide', { kind: 'business_plan', id: EVIDENCE_ID, approve: true }), env)).status).toBe(403);
  });
});

describe('the shared module the Ads and Business gateways call', () => {
  it('records only the gateway\'s own products', async () => {
    stubSupabase();
    const { env } = makeEnv();
    const base = { env, userId: USER_ID, networkCountry: 'AO', userAgent: null };
    expect((await recordTransferEvidence({ ...base, allowed: TRANSFER_EVIDENCE_PURPOSES.ads, form: evidenceForm({ purpose: 'HA', ...LOCATION }) })).status).toBe(200);
    expect((await recordTransferEvidence({ ...base, allowed: TRANSFER_EVIDENCE_PURPOSES.ads, form: evidenceForm({ purpose: 'HK', ...LOCATION }) })).status).toBe(400);
    expect((await recordTransferEvidence({ ...base, allowed: TRANSFER_EVIDENCE_PURPOSES.business, form: evidenceForm({ purpose: 'HC', ...LOCATION }) })).status).toBe(200);
    expect((await recordTransferEvidence({ ...base, allowed: TRANSFER_EVIDENCE_PURPOSES.business, form: evidenceForm({ purpose: 'HA', ...LOCATION }) })).status).toBe(400);
  });

  it('the member\'s selfies go with the account: the folder is in the account-deletion purge list', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'worker/index.ts'), 'utf8');
    expect(source).toContain('userObjectPrefixes(userId, [...ALLOWED_UPLOAD_BUCKETS, TRANSFER_EVIDENCE_FOLDER])');
    expect(TRANSFER_EVIDENCE_FOLDER).toBe('transfer-evidence');
  });

  it('the retention pass rides the fold tick of the first five minutes of each hour, and no other', async () => {
    for (const [minute, expected] of [[3, 1], [8, 0], [58, 0]] as const) {
      const calls = stubSupabase({ transfer_evidence_purge_due: { body: [] } });
      const { env } = makeEnv();
      const waits: Promise<unknown>[] = [];
      const ctx = { waitUntil: (p: Promise<unknown>) => { waits.push(Promise.resolve(p).catch(() => undefined)); }, passThroughOnException() {} } as unknown as ExecutionContext;
      await worker.scheduled({ cron: FOLD_CRON, scheduledTime: Date.UTC(2026, 10, 7, 12, minute), noRetry() {} } as ScheduledEvent, env as any, ctx);
      await Promise.all(waits);
      expect(calls.filter((call) => call.fn === 'transfer_evidence_purge_due'), `minute ${minute}`).toHaveLength(expected);
    }
  });

  it('retention: deletes what the database hands over (never a key outside the folder) and forgets it', async () => {
    const good = `private/transfer-evidence/${USER_ID}/${EVIDENCE_ID}.webp`;
    const calls = stubSupabase({
      transfer_evidence_purge_due: { body: [{ id: EVIDENCE_ID, key: good }, { id: OTHER_ID, key: 'avatars/x/y.jpg' }] },
      transfer_evidence_forget_keys: { body: 1 },
    });
    const { env, deleted } = makeEnv();
    expect(await purgeTransferEvidence(env)).toEqual({ enabled: true, due: 2, deleted: 1 });
    expect(deleted).toEqual([good]);
    expect(calls.find((call) => call.fn === 'transfer_evidence_forget_keys')!.body).toEqual({ p_ids: [EVIDENCE_ID] });
    // Without the service key it does nothing at all.
    const quiet = stubSupabase();
    expect(await purgeTransferEvidence(makeEnv({ serviceKey: false }).env)).toEqual({ enabled: false, due: 0, deleted: 0 });
    expect(quiet).toEqual([]);
  });
});
