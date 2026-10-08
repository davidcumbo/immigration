import { beforeEach, describe, expect, it, vi } from 'vitest';

// The chooser never opens a client; a driver that explodes proves it.
vi.mock('postgres', () => ({
  default: () => {
    throw new Error('the transport chooser must never create a client');
  },
}));

import {
  EDGE_CIRCUIT_OPEN_MS,
  EDGE_TRANSIENT_STREAK,
  HEALTH_RECHECK_MS,
  edgeCircuitOpen,
  edgeShadowFor,
  edgeTransportFor,
  isEdgeHealthFlag,
  markEdgeDbUnhealthy,
  noteEdgeAnswer,
  parseEdgeDbMode,
  parseEdgePaths,
  resetEdgeTransportForTests,
  type EdgePath,
} from './transport';
import type { EdgeAnswer } from './hyperdrive';
import { inRollout } from '../platform/rollout';
import { cacheKeys } from '../cache/keys';

/** An in-memory KV namespace holding cache.ts envelopes, plus a raw operator-written value. */
function fakeKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn(async (key: string) => { const raw = store.get(key); return raw === undefined ? null : JSON.parse(raw); }),
    put: vi.fn(async (key: string, value: string, _options?: unknown) => { store.set(key, value); }),
    delete: vi.fn(async (key: string) => { store.delete(key); }),
    stored(key: string): unknown { const raw = store.get(key); return raw === undefined ? null : JSON.parse(raw).value; },
  };
}

function envWith(overrides: Record<string, unknown> = {}) {
  const kv = fakeKv();
  const env = {
    EDGE_DB: 'on',
    EDGE_DB_PATHS: 'pools,maintenance,fanout,engagement',
    EDGE_DB_PERCENT: '100',
    HYPERDRIVE: { connectionString: 'postgres://hyperdrive.local/postgres' },
    CACHE_KV: kv,
    ...overrides,
  };
  return { env: env as any, kv };
}

const ok: EdgeAnswer = { ok: true, data: null, ms: 1 };
const config: EdgeAnswer = { ok: false, kind: 'config', code: '42501', ms: 1 };
const transient: EdgeAnswer = { ok: false, kind: 'transient', code: 'CONNECT_', ms: 1 };
const statement: EdgeAnswer = { ok: false, kind: 'statement', code: '22023', ms: 1 };
const timeout: EdgeAnswer = { ok: false, kind: 'timeout', code: '57014', ms: 1 };
const SUBJECT = 'a2f6b4d0-2222-4a11-9999-abcdefabcdef';
const T0 = 1_700_000_000_000;

beforeEach(() => {
  resetEdgeTransportForTests();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

describe('parsing the switches', () => {
  it('reads the mode exactly: lowercase on or shadow, everything else off', () => {
    expect(parseEdgeDbMode('on')).toBe('on');
    expect(parseEdgeDbMode('shadow')).toBe('shadow');
    for (const raw of ['ON ', 'On', ' on', 'yes', 'true', '1', '', undefined, null, 'off', 'drain', 0, {}]) {
      expect(parseEdgeDbMode(raw), String(raw)).toBe('off');
    }
  });

  it('reads the path list leniently on spacing and strictly on names', () => {
    expect([...parseEdgePaths('pools')]).toEqual(['pools']);
    expect([...parseEdgePaths(' pools , maintenance,fanout ,engagement ')].sort()).toEqual(['engagement', 'fanout', 'maintenance', 'pools']);
    expect([...parseEdgePaths('pools,Pools,POOLS,pool,engagement-x,everything,*')]).toEqual(['pools']);
    expect(parseEdgePaths('').size).toBe(0);
    expect(parseEdgePaths(undefined).size).toBe(0);
    expect(parseEdgePaths(['pools']).size).toBe(0);
  });
});

describe('choosing the transport', () => {
  it('answers postgrest whenever the binding is absent, whatever the switches say', async () => {
    const { env } = envWith({ HYPERDRIVE: undefined });
    for (const path of ['pools', 'maintenance', 'fanout', 'engagement'] as EdgePath[]) {
      expect(await edgeTransportFor(env, path, SUBJECT), path).toBe('postgrest');
    }
  });

  it('answers postgrest while the mode is off or shadow, and for a path that is not listed', async () => {
    expect(await edgeTransportFor(envWith({ EDGE_DB: 'off' }).env, 'pools')).toBe('postgrest');
    expect(await edgeTransportFor(envWith({ EDGE_DB: 'shadow' }).env, 'pools')).toBe('postgrest');
    expect(await edgeTransportFor(envWith({ EDGE_DB: 'shadow' }).env, 'engagement', SUBJECT)).toBe('postgrest');
    expect(await edgeTransportFor(envWith({ EDGE_DB: 'ON' }).env, 'pools')).toBe('postgrest');
    expect(await edgeTransportFor(envWith({ EDGE_DB_PATHS: 'pools,maintenance' }).env, 'fanout')).toBe('postgrest');
    expect(await edgeTransportFor(envWith({ EDGE_DB_PATHS: 'pools,maintenance' }).env, 'maintenance')).toBe('edge');
    expect(await edgeTransportFor(envWith({ EDGE_DB_PATHS: '' }).env, 'pools')).toBe('postgrest');
  });

  it('gates engagement by the percentage: 0, blank or a typo means nobody, deterministically', async () => {
    for (const percent of ['0', '', undefined, '5%', '101', 'all']) {
      const { env } = envWith({ EDGE_DB_PERCENT: percent });
      expect(await edgeTransportFor(env, 'engagement', SUBJECT), String(percent)).toBe('postgrest');
      // The other paths do not depend on the percentage.
      expect(await edgeTransportFor(env, 'pools'), String(percent)).toBe('edge');
    }
    expect(await edgeTransportFor(envWith({ EDGE_DB_PERCENT: '100' }).env, 'engagement', SUBJECT)).toBe('edge');
    expect(await edgeTransportFor(envWith({ EDGE_DB_PERCENT: '100' }).env, 'engagement')).toBe('edge');
  });

  it('uses inRollout on the chunk’s subject: deterministic and monotone in the percentage', async () => {
    const subjects = Array.from({ length: 40 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    for (const subject of subjects) {
      let wasEdge = false;
      for (const percent of [0, 1, 5, 25, 50, 75, 99, 100]) {
        const { env } = envWith({ EDGE_DB_PERCENT: String(percent) });
        const first = await edgeTransportFor(env, 'engagement', subject);
        expect(await edgeTransportFor(env, 'engagement', subject)).toBe(first);
        expect(first === 'edge', `${subject} at ${percent}`).toBe(inRollout('edge-db-engagement', subject, percent));
        if (wasEdge) expect(first, `${subject} left the cohort at ${percent}`).toBe('edge');
        wasEdge = first === 'edge';
      }
    }
  });
});

describe('the circuit', () => {
  it('opens at once on a config answer, platform-wide through KV, and closes after 120 s', async () => {
    const { env, kv } = envWith();
    expect(await edgeTransportFor(env, 'pools', undefined, T0)).toBe('edge');

    await noteEdgeAnswer(env, config, T0 + 1_000);
    expect(await edgeTransportFor(env, 'pools', undefined, T0 + 1_001)).toBe('postgrest');
    expect(await edgeTransportFor(env, 'engagement', SUBJECT, T0 + 1_001)).toBe('postgrest');
    const flag = kv.stored(cacheKeys.edgeDbHealth());
    expect(isEdgeHealthFlag(flag)).toBe(true);
    expect(flag).toEqual({ unhealthy: true, kind: 'config', at: T0 + 1_000 });
    const putOptions = kv.put.mock.calls[0][2] as unknown as { expirationTtl: number };
    expect(putOptions.expirationTtl).toBeLessThanOrEqual(EDGE_CIRCUIT_OPEN_MS / 1_000);

    expect(await edgeTransportFor(env, 'pools', undefined, T0 + 1_000 + EDGE_CIRCUIT_OPEN_MS - 1)).toBe('postgrest');
    expect(await edgeTransportFor(env, 'pools', undefined, T0 + 1_000 + EDGE_CIRCUIT_OPEN_MS)).toBe('edge');
  });

  it('is seen by another isolate (a fresh memo) through the flag, within one re-read', async () => {
    const { env } = envWith();
    await markEdgeDbUnhealthy(env, 'transient', T0);
    resetEdgeTransportForTests();
    expect(await edgeCircuitOpen(env, T0 + 5_000)).toBe(true);
    expect(await edgeTransportFor(env, 'maintenance', undefined, T0 + 5_000)).toBe('postgrest');
    resetEdgeTransportForTests();
    expect(await edgeCircuitOpen(env, T0 + EDGE_CIRCUIT_OPEN_MS + 1)).toBe(false);
  });

  it('opens after three consecutive transient answers; a success resets the streak', async () => {
    const { env, kv } = envWith();
    expect(EDGE_TRANSIENT_STREAK).toBe(3);
    await noteEdgeAnswer(env, transient, T0);
    await noteEdgeAnswer(env, transient, T0);
    await noteEdgeAnswer(env, ok, T0);
    await noteEdgeAnswer(env, transient, T0);
    await noteEdgeAnswer(env, transient, T0);
    expect(await edgeTransportFor(env, 'pools', undefined, T0)).toBe('edge');
    expect(kv.store.has(cacheKeys.edgeDbHealth())).toBe(false);

    await noteEdgeAnswer(env, transient, T0 + 10);
    expect(await edgeTransportFor(env, 'pools', undefined, T0 + 10)).toBe('postgrest');
    expect(kv.stored(cacheKeys.edgeDbHealth())).toMatchObject({ unhealthy: true, kind: 'transient', at: T0 + 10 });
  });

  it('leaves the circuit alone on a timeout or a statement failure', async () => {
    const { env, kv } = envWith();
    for (let i = 0; i < 10; i += 1) {
      await noteEdgeAnswer(env, statement, T0);
      await noteEdgeAnswer(env, timeout, T0);
    }
    expect(await edgeTransportFor(env, 'pools', undefined, T0)).toBe('edge');
    expect(kv.store.size).toBe(0);
  });

  it('honours the operator’s kill flag — a raw value — within one HEALTH_RECHECK_MS of a fresh memo', async () => {
    const { env, kv } = envWith();
    expect(await edgeTransportFor(env, 'pools', undefined, T0)).toBe('edge');

    // Written by hand: `wrangler kv key put … himmi:v2:edge-db:kill 1` — not an envelope.
    kv.store.set(cacheKeys.edgeDbKill(), '1');
    expect(await edgeTransportFor(env, 'pools', undefined, T0 + HEALTH_RECHECK_MS - 1)).toBe('edge');
    expect(await edgeTransportFor(env, 'pools', undefined, T0 + HEALTH_RECHECK_MS)).toBe('postgrest');
    expect(await edgeTransportFor(env, 'engagement', SUBJECT, T0 + HEALTH_RECHECK_MS)).toBe('postgrest');
    // The flag survives being read: it is not treated as a poisoned cache entry.
    expect(kv.store.has(cacheKeys.edgeDbKill())).toBe(true);
    expect(kv.delete).not.toHaveBeenCalled();

    // Lifted: deleted, or written as 0.
    kv.store.delete(cacheKeys.edgeDbKill());
    expect(await edgeTransportFor(env, 'pools', undefined, T0 + 2 * HEALTH_RECHECK_MS)).toBe('edge');
    kv.store.set(cacheKeys.edgeDbKill(), '"0"');
    expect(await edgeTransportFor(env, 'pools', undefined, T0 + 3 * HEALTH_RECHECK_MS)).toBe('edge');
    kv.store.set(cacheKeys.edgeDbKill(), '"stop"');
    expect(await edgeTransportFor(env, 'pools', undefined, T0 + 4 * HEALTH_RECHECK_MS)).toBe('postgrest');
  });

  it('reads KV at most once per HEALTH_RECHECK_MS per isolate', async () => {
    const { env, kv } = envWith();
    for (let i = 0; i < 50; i += 1) await edgeTransportFor(env, 'pools', undefined, T0 + i * 1_000);
    const reads = kv.get.mock.calls.length;
    expect(reads).toBe(2); // the kill flag and the health flag, once
    await edgeTransportFor(env, 'pools', undefined, T0 + HEALTH_RECHECK_MS);
    expect(kv.get.mock.calls.length).toBe(4);
  });

  it('keeps choosing edge when KV is unbound (local dev) and the memo is clean', async () => {
    const { env } = envWith({ CACHE_KV: undefined });
    expect(await edgeTransportFor(env, 'pools', undefined, T0)).toBe('edge');
    await noteEdgeAnswer(env, config, T0);
    // The isolate's own memo still opens the circuit without a KV write.
    expect(await edgeTransportFor(env, 'pools', undefined, T0 + 1)).toBe('postgrest');
  });
});

describe('shadow', () => {
  it('shadows only the pools refresh, only in shadow mode, only with the binding', async () => {
    expect(await edgeShadowFor(envWith({ EDGE_DB: 'shadow', EDGE_DB_PATHS: 'pools' }).env, 'pools')).toBe(true);
    for (const path of ['maintenance', 'fanout', 'engagement'] as EdgePath[]) {
      expect(await edgeShadowFor(envWith({ EDGE_DB: 'shadow' }).env, path), path).toBe(false);
    }
    expect(await edgeShadowFor(envWith({ EDGE_DB: 'on' }).env, 'pools')).toBe(false);
    expect(await edgeShadowFor(envWith({ EDGE_DB: 'shadow', EDGE_DB_PATHS: 'maintenance' }).env, 'pools')).toBe(false);
    expect(await edgeShadowFor(envWith({ EDGE_DB: 'shadow', HYPERDRIVE: undefined }).env, 'pools')).toBe(false);
  });

  it('stops while the kill flag is set or the circuit is open — the no-deploy rollback covers stage 1 too', async () => {
    const { env, kv } = envWith({ EDGE_DB: 'shadow', EDGE_DB_PATHS: 'pools' });
    expect(await edgeShadowFor(env, 'pools', T0)).toBe(true);

    kv.store.set(cacheKeys.edgeDbKill(), '1');
    expect(await edgeShadowFor(env, 'pools', T0 + HEALTH_RECHECK_MS)).toBe(false);
    kv.store.delete(cacheKeys.edgeDbKill());
    expect(await edgeShadowFor(env, 'pools', T0 + 2 * HEALTH_RECHECK_MS)).toBe(true);

    // A config answer from a shadow read opens the circuit for the shadow reads as well …
    await noteEdgeAnswer(env, config, T0 + 2 * HEALTH_RECHECK_MS);
    expect(await edgeShadowFor(env, 'pools', T0 + 2 * HEALTH_RECHECK_MS + 1)).toBe(false);
    // … in every isolate, through the flag, and for exactly as long as the circuit stays open.
    resetEdgeTransportForTests();
    expect(await edgeShadowFor(env, 'pools', T0 + 2 * HEALTH_RECHECK_MS + 2)).toBe(false);
    resetEdgeTransportForTests();
    expect(await edgeShadowFor(env, 'pools', T0 + 2 * HEALTH_RECHECK_MS + EDGE_CIRCUIT_OPEN_MS)).toBe(true);
  });
});

describe('what the circuit says', () => {
  const circuitLines = () => vi.mocked(console.log).mock.calls
    .map((call) => JSON.parse(String(call[0])) as Record<string, unknown>)
    .filter((line) => line.msg === 'edge_db_circuit');

  beforeEach(() => {
    vi.mocked(console.log).mockClear();
  });

  it('logs one line when it opens — config at once, transient on the third — and one when it closes', async () => {
    const { env } = envWith();
    await noteEdgeAnswer(env, transient, T0);
    await noteEdgeAnswer(env, transient, T0 + 1);
    expect(circuitLines()).toEqual([]);
    await noteEdgeAnswer(env, transient, T0 + 2);
    expect(circuitLines()).toEqual([{ msg: 'edge_db_circuit', state: 'open', reason: 'transient', at: T0 + 2 }]);
    // Open and re-checked: nothing new to say.
    expect(await edgeTransportFor(env, 'pools', undefined, T0 + 10)).toBe('postgrest');
    expect(await edgeTransportFor(env, 'pools', undefined, T0 + HEALTH_RECHECK_MS + 10)).toBe('postgrest');
    expect(circuitLines()).toHaveLength(1);
    // Closed on the first choice after the 120 s.
    expect(await edgeTransportFor(env, 'pools', undefined, T0 + 2 + EDGE_CIRCUIT_OPEN_MS)).toBe('edge');
    expect(circuitLines()).toEqual([
      { msg: 'edge_db_circuit', state: 'open', reason: 'transient', at: T0 + 2 },
      { msg: 'edge_db_circuit', state: 'closed', reason: 'transient', at: T0 + 2 + EDGE_CIRCUIT_OPEN_MS },
    ]);

    vi.mocked(console.log).mockClear();
    await noteEdgeAnswer(env, config, T0 + 300_000);
    expect(circuitLines()).toEqual([{ msg: 'edge_db_circuit', state: 'open', reason: 'config', at: T0 + 300_000 }]);
    expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toContain('42501'); // the reason, not the answer
  });

  it('logs a circuit another isolate opened, and the kill flag being honoured and lifted, once each', async () => {
    const { env, kv } = envWith();
    await markEdgeDbUnhealthy(env, 'config', T0);
    resetEdgeTransportForTests();
    vi.mocked(console.log).mockClear();
    expect(await edgeTransportFor(env, 'pools', undefined, T0 + 5_000)).toBe('postgrest');
    expect(await edgeTransportFor(env, 'pools', undefined, T0 + 6_000)).toBe('postgrest');
    expect(circuitLines()).toEqual([{ msg: 'edge_db_circuit', state: 'open', reason: 'config', at: T0 + 5_000 }]);
    kv.store.delete(cacheKeys.edgeDbHealth());

    // The kill flag takes over an already open circuit: still open, a new reason — one line, and
    // none for the re-reads that find the flag still there.
    kv.store.set(cacheKeys.edgeDbKill(), '1');
    for (const at of [T0 + 5_000 + HEALTH_RECHECK_MS, T0 + 5_000 + 2 * HEALTH_RECHECK_MS, T0 + 5_000 + 3 * HEALTH_RECHECK_MS]) {
      expect(await edgeTransportFor(env, 'pools', undefined, at)).toBe('postgrest');
    }
    expect(circuitLines().slice(1)).toEqual([{ msg: 'edge_db_circuit', state: 'open', reason: 'kill', at: T0 + 5_000 + HEALTH_RECHECK_MS }]);
    kv.store.delete(cacheKeys.edgeDbKill());
    expect(await edgeTransportFor(env, 'pools', undefined, T0 + 5_000 + 4 * HEALTH_RECHECK_MS)).toBe('edge');
    expect(circuitLines().at(-1)).toEqual({ msg: 'edge_db_circuit', state: 'closed', reason: 'kill', at: T0 + 5_000 + 4 * HEALTH_RECHECK_MS });
    expect(circuitLines()).toHaveLength(3);
  });

  it('says nothing while nothing changes', async () => {
    const { env } = envWith();
    for (let i = 0; i < 20; i += 1) expect(await edgeTransportFor(env, 'pools', undefined, T0 + i * 30_000)).toBe('edge');
    await noteEdgeAnswer(env, ok, T0);
    await noteEdgeAnswer(env, statement, T0);
    await noteEdgeAnswer(env, timeout, T0);
    expect(circuitLines()).toEqual([]);
  });
});
