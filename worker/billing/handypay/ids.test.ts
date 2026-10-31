import { describe, expect, it } from 'vitest';
import {
  isChargeId,
  isCheckoutSessionId,
  isCustomerId,
  isDisputeId,
  isEventId,
  isPaymentIntentId,
  isPriceId,
  isRefundId,
  isSubscriptionId,
} from './ids';

type Kind = readonly [name: string, prefix: string, isKind: (value: unknown) => boolean];

const KINDS: readonly Kind[] = [
  ['checkout session', 'cs_', isCheckoutSessionId],
  ['subscription', 'sub_', isSubscriptionId],
  ['customer', 'cus_', isCustomerId],
  ['payment intent', 'pi_', isPaymentIntentId],
  ['charge', 'ch_', isChargeId],
  ['dispute', 'dp_', isDisputeId],
  ['refund', 're_', isRefundId],
  ['event', 'evt_', isEventId],
  ['price', 'price_', isPriceId],
];

describe.each(KINDS)('%s ids', (_name, prefix, isKind) => {
  it.each([
    ['six characters, the shortest the vendor itself shows (evt_abc123)', 'abc123'],
    ['a Stripe-shaped base62 body', 'NaB7xQ2mK9pLrT4vYz8wC1dE'],
    ['a live/test mode marker with an underscore', 'test_bZM1pgbnVRLRmTD6bpNWRO15EHu1iJLgpwaJlybDBkNLrWzhrszmzi1Tia'],
    ['hyphens', 'abc-123-def-456'],
    ['all four classes at once', 'aZ09_-aZ09_-'],
    ['two hundred characters, the longest allowed', 'a'.repeat(200)],
  ])('accepts %s', (_label, body) => {
    expect(isKind(`${prefix}${body}`)).toBe(true);
  });

  it('counts the body, not the prefix: five characters fail, 201 fail', () => {
    expect(isKind(`${prefix}abcde`)).toBe(false);
    expect(isKind(`${prefix}${'a'.repeat(201)}`)).toBe(false);
    expect(isKind(prefix)).toBe(false);
  });

  it('wants the prefix exactly, at the start, in lower case', () => {
    expect(isKind('abcdef123456')).toBe(false);
    expect(isKind(`x${prefix}abcdef`)).toBe(false);
    expect(isKind(` ${prefix}abcdef`)).toBe(false);
    expect(isKind(`${prefix.toUpperCase()}abcdef`)).toBe(false);
    expect(isKind(`${prefix.slice(0, -1)}abcdef`)).toBe(false);
  });

  it.each([
    ['a space', 'abc def1'],
    ['a trailing space', 'abcdef1 '],
    ['a tab', 'abc\tdef1'],
    ['a newline', 'abcdef12\n'],
    ['a newline in the middle', 'abc\ndef12'],
    ['a carriage return', 'abcdef12\r'],
    ['a NUL', 'abc\u0000def1'],
    ['a slash', 'abc/def12'],
    ['a path traversal', '../../abcdef'],
    ['a backslash', 'abc\\def12'],
    ['a dot', 'abc.def12'],
    ['a colon', 'abc:def12'],
    ['a percent escape', 'abc%2Fdef12'],
    ['a query string', 'abcdef?x=1'],
    ['a fragment', 'abcdef#x'],
    ['an at sign', 'abc@def12'],
    ['a quote', "abc'def12"],
    ['an angle bracket', 'abc<def12'],
    ['an accented letter', 'abcdéf12'],
    ['an Arabic-Indic digit', 'abcdef٣'],
    ['an emoji', 'abcdef\u{1F4B3}'],
    ['a zero-width space', 'abc​def12'],
    ['a bidirectional override', 'abc‮def12'],
  ])('refuses %s', (_label, body) => {
    expect(isKind(`${prefix}${body}`)).toBe(false);
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a number', 123456789],
    ['a boolean', true],
    ['an object', {}],
    ['an array holding a valid id', ['placeholder']],
    ['a symbol', Symbol('id')],
  ])('refuses %s', (_label, value) => {
    expect(isKind(value)).toBe(false);
  });

  it('refuses a String object, which only looks like a string', () => {
    expect(isKind(new String(`${prefix}abcdef`))).toBe(false);
  });

  it('refuses a hostile megabyte in one pass instead of backtracking', () => {
    const started = performance.now();
    expect(isKind(`${prefix}${'a'.repeat(1_000_000)}!`)).toBe(false);
    expect(isKind(`${prefix}${'a-'.repeat(500_000)}`)).toBe(false);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('the kinds are told apart by their prefix', () => {
  it('accepts an id for its own kind only', () => {
    for (const [, prefix, isKind] of KINDS) {
      const id = `${prefix}abcdef123456`;
      const accepting = KINDS.filter(([, , other]) => other(id)).map(([name]) => name);
      expect(accepting, id).toHaveLength(1);
      expect(isKind(id)).toBe(true);
    }
  });

  it('does not take a customer id for a checkout session although both start with c', () => {
    expect(isCheckoutSessionId('cus_abcdef123456')).toBe(false);
    expect(isCustomerId('cs_abcdef123456')).toBe(false);
  });
});

describe('ids from the vendor documentation and the contract fixtures', () => {
  it.each([
    ['evt_abc123 (the documentation sample)', isEventId, 'evt_abc123'],
    ['evt_ZkJDz1ciSvISQtoxYNIg6zSi', isEventId, 'evt_ZkJDz1ciSvISQtoxYNIg6zSi'],
    ['cs_test_bZM1pgbnVRLRmTD6bpNWRO15EHu1iJLgpwaJlybDBkNLrWzhrszmzi1Tia', isCheckoutSessionId, 'cs_test_bZM1pgbnVRLRmTD6bpNWRO15EHu1iJLgpwaJlybDBkNLrWzhrszmzi1Tia'],
    ['cs_live_ (the refund sample)', isCheckoutSessionId, 'cs_live_abcdefghijkl'],
    ['sub_tAsn2XBtw94DgyX51DaLsTDH', isSubscriptionId, 'sub_tAsn2XBtw94DgyX51DaLsTDH'],
    ['cus_rmPkskDztxHU04', isCustomerId, 'cus_rmPkskDztxHU04'],
    ['pi_A8BFDz5rcrmofZaHAheimyYl', isPaymentIntentId, 'pi_A8BFDz5rcrmofZaHAheimyYl'],
    ['dp_z01vU6sJUPlbZJpH8KdtEXCz', isDisputeId, 'dp_z01vU6sJUPlbZJpH8KdtEXCz'],
    ['price_UxIpv52ksc09xNnHWKzk7hHj', isPriceId, 'price_UxIpv52ksc09xNnHWKzk7hHj'],
  ])('accepts %s', (_label, isKind, id) => {
    expect(isKind(id)).toBe(true);
  });
});
