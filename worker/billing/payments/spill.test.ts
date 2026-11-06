import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drainSpill, SPILL_PREFIX, SPILL_TTL_SECONDS, spillEvent, type SpillRecord } from './spill';
import { createMemoryKv, paymentsHarness, rpcOk, rpcRaise, TEST_SERVICE_KEY, type PaymentsHarness } from './testkit';

const SHA = 'a'.repeat(64);
const record = (overrides: Partial<SpillRecord> = {}): SpillRecord => ({
  event_id: 'evt_ZkJDz1ciSvISQtoxYNIg6zSi',
  type: 'checkout.session.completed',
  livemode: true,
  created: 1793448000,
  sha256: SHA,
  subject: { sessionId: 'cs_test_bZM1pgbnVRLRmTD6bpNWRO15EHu1iJLgpwaJlybDBkNLrWzhrszmzi1Tia', order_id: '7c9e6679-7425-40de-944b-e07fc1f90ae7' },
  ...overrides,
});

let harness: PaymentsHarness;
let errors: string[];

beforeEach(() => {
  harness = paymentsHarness();
  harness.stubGlobalFetch();
  errors = [];
  vi.spyOn(console, 'error').mockImplementation((line: unknown) => {
    errors.push(String(line));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  harness.verify();
});

describe('spillEvent', () => {
  it('parks the record under pay-spill:<event id> with a 14 day TTL', async () => {
    expect(await spillEvent(harness.kv, record())).toBe(true);
    expect(SPILL_PREFIX).toBe('pay-spill:');
    expect(SPILL_TTL_SECONDS).toBe(14 * 24 * 3600);
    expect(harness.kv.keys()).toEqual(['pay-spill:evt_ZkJDz1ciSvISQtoxYNIg6zSi']);
    expect(harness.kv.puts).toHaveLength(1);
    expect(harness.kv.puts[0].expirationTtl).toBe(1_209_600);
  });

  // The mutation "the spill record gains a body field" must turn these red.
  it('stores exactly six fields and nothing else, whatever the caller hands it', async () => {
    const hostile = {
      ...record(),
      body: '{"customer_email":"ada@example.com"}',
      raw: 'x',
      shape: ['data.object.id:string'],
      email: 'ada@example.com',
      customer_details: { name: 'Ada' },
    };
    expect(await spillEvent(harness.kv, hostile)).toBe(true);
    const stored = JSON.parse(harness.kv.stored('pay-spill:evt_ZkJDz1ciSvISQtoxYNIg6zSi') ?? 'null');
    expect(Object.keys(stored).sort()).toEqual(['created', 'event_id', 'livemode', 'sha256', 'subject', 'type']);
    expect(JSON.stringify(stored)).not.toMatch(/ada|example\.com|customer|body|raw/);
  });

  // The mutation "the spill keeps an e-mail" must turn these red.
  it('keeps only id-shaped subject values: an e-mail, a name or a sentence is dropped, not stored', async () => {
    const subject = {
      sessionId: 'cs_test_abc12345',
      customer_email: 'ada@example.com',
      name: 'Ada Lovelace',
      note: 'refund to ada.lovelace@example.com please',
      dotted: 'a.b',
      empty: '',
      long: 'x'.repeat(201),
      ok_uuid: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    };
    await spillEvent(harness.kv, record({ subject }));
    const stored = harness.kv.stored('pay-spill:evt_ZkJDz1ciSvISQtoxYNIg6zSi') ?? '';
    expect(JSON.parse(stored).subject).toEqual({ sessionId: 'cs_test_abc12345', ok_uuid: '7c9e6679-7425-40de-944b-e07fc1f90ae7' });
    expect(stored).not.toContain('@');
    expect(stored).not.toContain('Ada');
  });

  it('drops a subject entry whose key is not a plain name, and a value that is not text', async () => {
    const subject = { 'a@b.c': 'cs_test_abc12345', 'bad key': 'cs_test_abc12345', n: 5, flag: true, nested: { id: 'cs_test_abc12345' }, list: ['cs_test_abc12345'], good: 'cs_test_abc12345' };
    // @ts-expect-error deliberately not a string-to-string map
    await spillEvent(harness.kv, record({ subject }));
    expect(JSON.parse(harness.kv.stored('pay-spill:evt_ZkJDz1ciSvISQtoxYNIg6zSi') ?? '').subject).toEqual({ good: 'cs_test_abc12345' });
  });

  it('keeps at most twelve subject entries', async () => {
    const subject = Object.fromEntries(Array.from({ length: 40 }, (_unused, index) => [`id${index}`, `cs_test_abc${index}`]));
    await spillEvent(harness.kv, record({ subject }));
    expect(Object.keys(JSON.parse(harness.kv.stored('pay-spill:evt_ZkJDz1ciSvISQtoxYNIg6zSi') ?? '').subject)).toHaveLength(12);
  });

  it('survives a subject that is not an object', async () => {
    // @ts-expect-error deliberately not an object
    expect(await spillEvent(harness.kv, record({ subject: 'ada@example.com' }))).toBe(true);
    expect(JSON.parse(harness.kv.stored('pay-spill:evt_ZkJDz1ciSvISQtoxYNIg6zSi') ?? '').subject).toEqual({});
  });

  it('can park an event whose body could not be parsed, under its synthetic id', async () => {
    const id = `hash_${'0123456789abcdef'.repeat(3).slice(0, 40)}`;
    expect(await spillEvent(harness.kv, record({ event_id: id, type: 'unknown', subject: {} }))).toBe(true);
    expect(harness.kv.keys()).toEqual([`pay-spill:${id}`]);
  });

  it('keeps a record per event: a redelivery overwrites instead of piling up', async () => {
    await spillEvent(harness.kv, record());
    await spillEvent(harness.kv, record());
    expect(harness.kv.keys()).toHaveLength(1);
  });

  it('stores livemode null as null, never as a default', async () => {
    await spillEvent(harness.kv, record({ livemode: null }));
    expect(JSON.parse(harness.kv.stored('pay-spill:evt_ZkJDz1ciSvISQtoxYNIg6zSi') ?? '').livemode).toBeNull();
  });

  it('answers false when there is no KV at all', async () => {
    expect(await spillEvent(undefined, record())).toBe(false);
  });

  it('answers false, without throwing, when KV fails', async () => {
    harness.kv.breakOperations('put');
    expect(await spillEvent(harness.kv, record())).toBe(false);
  });

  it.each([
    ['an event id that is not an event id', { event_id: 'pay-spill:../x' }],
    ['an event id with a space', { event_id: 'evt_abc def1234' }],
    ['a synthetic id of the wrong length', { event_id: 'hash_abc' }],
    ['an empty event id', { event_id: '' }],
    ['a type that is not a label', { type: 'Checkout Session' }],
    ['a type that is empty', { type: '' }],
    ['a hash of the wrong length', { sha256: 'abc' }],
    ['a hash that is not hex', { sha256: 'z'.repeat(64) }],
    ['an upper-case hash', { sha256: 'A'.repeat(64) }],
    ['a created that is negative', { created: -1 }],
    ['a created that is a fraction', { created: 1.5 }],
    ['a created that is NaN', { created: Number.NaN }],
    // @ts-expect-error deliberately wrong types
    ['a livemode that is a string', { livemode: 'true' }],
  ])('refuses to park a record with %s, and stores nothing', async (_label, change) => {
    expect(await spillEvent(harness.kv, record(change))).toBe(false);
    expect(harness.kv.keys()).toEqual([]);
  });
});

describe('drainSpill', () => {
  beforeEach(() => {
    harness.rpc.script('payment_event_claim', rpcOk({ claimed: true, status: 'received' }));
  });

  async function park(count: number): Promise<string[]> {
    const ids = Array.from({ length: count }, (_unused, index) => `evt_DRAIN${String(index).padStart(6, '0')}`);
    for (const id of ids) await spillEvent(harness.kv, record({ event_id: id }));
    return ids;
  }

  it('claims each parked record through the service role, with the arguments of the SQL, and deletes the key', async () => {
    const [id] = await park(1);
    expect(await drainSpill(harness.env, 20)).toBe(1);
    const [call] = harness.rpc.callsOf('payment_event_claim');
    expect(call.credential).toBe('service');
    expect(call.args).toEqual({
      p_event_id: id,
      p_type: 'checkout.session.completed',
      p_livemode: true,
      p_provider_created: 1793448000,
      p_body_sha256: SHA,
      p_shape: null,
      p_subject: record().subject,
      p_status: 'received',
      p_outcome: null,
    });
    expect(harness.kv.keys()).toEqual([]);
  });

  it('spends no HandyPay request: draining needs none', async () => {
    await park(3);
    await drainSpill(harness.env, 20);
    expect(harness.handyPayRequests()).toEqual([]);
  });

  it('drains at most `limit` records per call and leaves the rest for the next tick', async () => {
    await park(5);
    expect(await drainSpill(harness.env, 2)).toBe(2);
    expect(harness.kv.keys()).toHaveLength(3);
    expect(await drainSpill(harness.env, 20)).toBe(3);
    expect(harness.kv.keys()).toEqual([]);
  });

  it('counts a duplicate as claimed and deletes its key', async () => {
    harness.rpc.script('payment_event_claim', rpcOk({ claimed: false, status: 'done', body_changed: false }));
    await park(1);
    expect(await drainSpill(harness.env, 20)).toBe(1);
    expect(harness.kv.keys()).toEqual([]);
  });

  it('leaves a record in place when the database is still unavailable, and carries on with the others', async () => {
    const ids = await park(3);
    harness.rpc.script('payment_event_claim', (args) => (args.p_event_id === ids[1] ? rpcRaise('57P03', 'cannot connect now', 503) : rpcOk({ claimed: true, status: 'received' })));
    expect(await drainSpill(harness.env, 20)).toBe(2);
    expect(harness.kv.keys()).toEqual([`pay-spill:${ids[1]}`]);
  });

  it('leaves a record in place on a network failure of the call itself', async () => {
    await park(1);
    harness.rpc.script('payment_event_claim', () => {
      throw new Error('socket hang up');
    });
    expect(await drainSpill(harness.env, 20)).toBe(0);
    expect(harness.kv.keys()).toHaveLength(1);
  });

  it('claims once more without the subject when the database refuses the input for good, then deletes the key', async () => {
    await park(1);
    harness.rpc.script('payment_event_claim', (args) => (Object.keys(args.p_subject as object).length > 0 ? rpcRaise('22023', 'invalid_parameter', 400) : rpcOk({ claimed: true, status: 'received' })));
    expect(await drainSpill(harness.env, 20)).toBe(1);
    expect(harness.rpc.callsOf('payment_event_claim').map((call) => Object.keys(call.args.p_subject as object).length)).toEqual([2, 0]);
    expect(harness.kv.keys()).toEqual([]);
  });

  it('gives up on a record the database refuses twice: an alert, the key deleted, not counted', async () => {
    await park(1);
    harness.rpc.script('payment_event_claim', rpcRaise('23514', 'check_violation', 400));
    expect(await drainSpill(harness.env, 20)).toBe(0);
    expect(harness.rpc.callsOf('payment_event_claim')).toHaveLength(2); // with the subject, then without it
    expect(harness.kv.keys()).toEqual([]);
    expect(errors.some((line) => line.includes('event_unclaimable'))).toBe(true);
  });

  it('does not try twice when the record has no subject to drop', async () => {
    await spillEvent(harness.kv, record({ subject: {} }));
    harness.rpc.script('payment_event_claim', rpcRaise('22001', 'too_long', 400));
    await drainSpill(harness.env, 20);
    expect(harness.rpc.callsOf('payment_event_claim')).toHaveLength(1);
  });

  it('deletes a stored value that is not a record, without calling the database', async () => {
    await harness.kv.put('pay-spill:garbage', 'not json');
    await harness.kv.put('pay-spill:array', '[1,2]');
    await harness.kv.put('pay-spill:wrong', JSON.stringify({ event_id: 'evt_abc12345', type: 'x', created: 'soon', sha256: SHA, livemode: true, subject: {} }));
    expect(await drainSpill(harness.env, 20)).toBe(0);
    expect(harness.rpc.calls).toEqual([]);
    expect(harness.kv.keys()).toEqual([]);
  });

  it('re-cleans what it reads: a tampered stored record cannot carry a body or an e-mail into the claim', async () => {
    const tampered = { ...record(), body: 'secret body', subject: { sessionId: 'cs_test_abc12345', email: 'ada@example.com' } };
    await harness.kv.put('pay-spill:evt_ZkJDz1ciSvISQtoxYNIg6zSi', JSON.stringify(tampered));
    await drainSpill(harness.env, 20);
    const [call] = harness.rpc.callsOf('payment_event_claim');
    expect(call.args.p_subject).toEqual({ sessionId: 'cs_test_abc12345' });
    expect(JSON.stringify(call.args)).not.toMatch(/secret body|ada@/);
  });

  it('does nothing without KV, without a usable limit, or when KV cannot list', async () => {
    await park(2);
    expect(await drainSpill({ ...harness.env, CACHE_KV: undefined }, 20)).toBe(0);
    expect(await drainSpill(harness.env, 0)).toBe(0);
    expect(await drainSpill(harness.env, -3)).toBe(0);
    expect(await drainSpill(harness.env, 1.5)).toBe(0);
    harness.kv.breakOperations('list');
    expect(await drainSpill(harness.env, 20)).toBe(0);
    expect(harness.rpc.calls).toEqual([]);
  });

  it('survives a KV that cannot delete: the claim is idempotent, the key expires by itself', async () => {
    await park(1);
    harness.kv.breakOperations('delete');
    expect(await drainSpill(harness.env, 20)).toBe(1);
  });

  it('survives a KV that cannot read one record, and leaves it for the next tick', async () => {
    await park(1);
    harness.kv.breakOperations('get');
    expect(await drainSpill(harness.env, 20)).toBe(0);
    expect(harness.kv.keys()).toHaveLength(1);
  });

  it('with no service key, claims nothing and keeps every record', async () => {
    const bare = paymentsHarness({ serviceKey: null });
    bare.stubGlobalFetch();
    await spillEvent(bare.kv, record());
    expect(await drainSpill(bare.env, 20)).toBe(0);
    expect(bare.kv.keys()).toHaveLength(1);
    expect(bare.rpc.calls).toEqual([]);
  });

  it('only ever touches keys under pay-spill:', async () => {
    await harness.kv.put('feed:home', 'x');
    await park(1);
    await drainSpill(harness.env, 20);
    expect(harness.kv.keys()).toEqual(['feed:home']);
  });
});

describe('the credential of the claim', () => {
  it('is the service key, and only the service key', async () => {
    harness.rpc.script('payment_event_claim', rpcOk({ claimed: true, status: 'received' }));
    await spillEvent(harness.kv, record());
    await drainSpill(harness.env, 20);
    expect(harness.env.SUPABASE_SERVICE_ROLE_KEY).toBe(TEST_SERVICE_KEY);
    expect(harness.rpc.calls.map((call) => call.credential)).toEqual(['service']);
  });
});

describe('the in-memory KV the tests run on', () => {
  it('lists by prefix, in key order, up to the limit', async () => {
    const kv = createMemoryKv();
    await kv.put('b:2', '2');
    await kv.put('a:1', '1');
    await kv.put('b:1', '1');
    expect((await kv.list({ prefix: 'b:' })).keys.map((key) => key.name)).toEqual(['b:1', 'b:2']);
    expect((await kv.list({ limit: 2 })).keys.map((key) => key.name)).toEqual(['a:1', 'b:1']);
  });
});
