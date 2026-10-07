import { describe, expect, it } from 'vitest';
import { applyAuthGuard, parseAuthGuardOp, type AuthGuardState, type LockPolicy } from './guard';

const policy: LockPolicy = { freeFailures: 4, lockSeconds: [30, 60], decaySeconds: 3600 };

function run(ops: Array<Parameters<typeof applyAuthGuard>[1]>, now = 1_000_000) {
  let state: AuthGuardState | undefined;
  return ops.map((op) => {
    const step = applyAuthGuard(state, op, now);
    state = step.state;
    return step.result;
  });
}

describe('lock', () => {
  it('allows the free failures, then waits that grow and repeat the last step', () => {
    const results = run(Array.from({ length: 7 }, () => ({ op: 'lock-fail' as const, policy })));
    expect(results.map((r) => r.retryAfterSeconds)).toEqual([0, 0, 0, 0, 30, 60, 60]);
    expect(results.map((r) => r.freeFailuresLeft)).toEqual([3, 2, 1, 0, 0, 0, 0]);
  });

  // Real clocks are never 0; the guard reads a zero timestamp as "never happened".
  const T0 = 1_791_000_000_000;

  it('refuses while locked and allows again once the wait is over', () => {
    let state: AuthGuardState | undefined;
    for (let i = 0; i < 5; i += 1) state = applyAuthGuard(state, { op: 'lock-fail', policy }, T0).state;
    expect(applyAuthGuard(state, { op: 'lock-check' }, T0 + 10_000).result).toEqual({ allowed: false, retryAfterSeconds: 20 });
    expect(applyAuthGuard(state, { op: 'lock-check' }, T0 + 30_000).result.allowed).toBe(true);
  });

  it('forgets old failures after the quiet period', () => {
    let state: AuthGuardState | undefined;
    for (let i = 0; i < 4; i += 1) state = applyAuthGuard(state, { op: 'lock-fail', policy }, T0).state;
    const later = applyAuthGuard(state, { op: 'lock-fail', policy }, T0 + 3_601_000);
    expect(later.state.failures).toBe(1);
    expect(later.result.retryAfterSeconds).toBe(0);
  });

  it('a success clears the lock', () => {
    let state: AuthGuardState | undefined;
    for (let i = 0; i < 6; i += 1) state = applyAuthGuard(state, { op: 'lock-fail', policy }, T0).state;
    state = applyAuthGuard(state, { op: 'lock-reset' }, T0).state;
    expect(applyAuthGuard(state, { op: 'lock-check' }, T0).result).toEqual({ allowed: true, retryAfterSeconds: 0 });
  });
});

describe('once', () => {
  const T0 = 1_791_000_000_000;

  it('allows one action per interval', () => {
    let state: AuthGuardState | undefined;
    expect(applyAuthGuard(state, { op: 'once-check', intervalSeconds: 86_400 }, T0).result.allowed).toBe(true);
    state = applyAuthGuard(state, { op: 'once-mark' }, T0).state;
    expect(applyAuthGuard(state, { op: 'once-check', intervalSeconds: 86_400 }, T0 + 3_600_000).result).toEqual({
      allowed: false,
      retryAfterSeconds: 82_800,
    });
    expect(applyAuthGuard(state, { op: 'once-check', intervalSeconds: 86_400 }, T0 + 86_400_000).result.allowed).toBe(true);
  });
});

describe('parseAuthGuardOp', () => {
  it('refuses anything malformed', () => {
    expect(parseAuthGuardOp(null)).toBeNull();
    expect(parseAuthGuardOp({ op: 'drop-table' })).toBeNull();
    expect(parseAuthGuardOp({ op: 'lock-fail', policy: { freeFailures: -1, lockSeconds: [30], decaySeconds: 3600 } })).toBeNull();
    expect(parseAuthGuardOp({ op: 'lock-fail', policy: { freeFailures: 1, lockSeconds: [], decaySeconds: 3600 } })).toBeNull();
    expect(parseAuthGuardOp({ op: 'lock-fail', policy: { freeFailures: 1, lockSeconds: [999_999], decaySeconds: 3600 } })).toBeNull();
    expect(parseAuthGuardOp({ op: 'once-check', intervalSeconds: 1.5 })).toBeNull();
    expect(parseAuthGuardOp({ op: 'lock-fail', policy })).toEqual({ op: 'lock-fail', policy });
  });
});
