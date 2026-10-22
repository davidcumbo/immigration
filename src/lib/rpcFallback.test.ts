import { describe, expect, it } from 'vitest';
import { isMissingRpc, rpcRefusal } from './rpcFallback';

describe('rpcRefusal', () => {
  it('reads the HTTP status, the hint and the details of a database refusal', () => {
    expect(rpcRefusal({ code: '409', hint: 'booking_limit_reached', details: 'pending', message: 'x' })).toEqual({
      status: 409,
      hint: 'booking_limit_reached',
      details: 'pending',
    });
  });

  it('answers the details as null when the refusal carries none', () => {
    expect(rpcRefusal({ code: '422', hint: 'booking_slot_invalid', details: null })).toEqual({
      status: 422,
      hint: 'booking_slot_invalid',
      details: null,
    });
  });

  it('reads the insert trigger rate limit, which answers 429 with the hint rate_limited', () => {
    expect(rpcRefusal({ code: '429', hint: 'rate_limited', message: 'x' })).toEqual({
      status: 429,
      hint: 'rate_limited',
      details: null,
    });
  });

  it('is null for an error that is not an HTTP refusal: a SQLSTATE, a missing hint, an empty hint', () => {
    expect(rpcRefusal({ code: '53400', hint: null, message: 'x' })).toBeNull();
    expect(rpcRefusal({ code: '22001', hint: 'x', message: 'x' })).toBeNull();
    expect(rpcRefusal({ code: '409', hint: '', message: 'x' })).toBeNull();
    expect(rpcRefusal({ code: '409', message: 'x' })).toBeNull();
  });

  it('is null for anything that is not an object', () => {
    expect(rpcRefusal(null)).toBeNull();
    expect(rpcRefusal('409')).toBeNull();
    expect(rpcRefusal(new Error('network'))).toBeNull();
  });
});

describe('isMissingRpc', () => {
  it('reads only the two codes that mean the function is not deployed', () => {
    expect(isMissingRpc({ code: 'PGRST202' })).toBe(true);
    expect(isMissingRpc({ code: '42883' })).toBe(true);
    expect(isMissingRpc({ code: '409' })).toBe(false);
  });
});
