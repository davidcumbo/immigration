import { describe, expect, it } from 'vitest';
import { isCurrencyCode, isMachineToken, isRecord, isUnixSeconds, METADATA_LIMITS, own, readMetadata, UNSAFE_KEYS } from './untrusted';

describe('isCurrencyCode and isMachineToken (the one test each, L7-5)', () => {
  it.each(['usd', 'eur', 'xof'])('takes %s as a currency', (value) => expect(isCurrencyCode(value)).toBe(true));
  it.each(['USD', 'us', 'usdd', 'u$d', ' usd', 'usd\n', '', null, undefined, 3, ['usd']])('refuses %j as a currency', (value) => expect(isCurrencyCode(value)).toBe(false));
  it.each(['card_unavailable', 'a', 'x'.repeat(64), '4xx_9'])('takes %s as a machine token', (value) => expect(isMachineToken(value)).toBe(true));
  it.each(['Card', 'with space', 'dash-ed', 'x'.repeat(65), '', 'a\n', null, undefined, 1])('refuses %j as a machine token', (value) => expect(isMachineToken(value)).toBe(false));
});

describe('isRecord', () => {
  it('accepts what JSON.parse makes of an object', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(JSON.parse('{"a":{"b":[1]}}'))).toBe(true);
    expect(isRecord(Object.create(null))).toBe(true);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['an array', []],
    ['a string', 'x'],
    ['a number', 1],
    ['a boolean', true],
    ['a function', () => 1],
    ['a Date', new Date(0)],
    ['a Map', new Map()],
    ['a class instance', new (class Thing {})()],
  ])('refuses %s', (_label, value) => {
    expect(isRecord(value)).toBe(false);
  });
});

describe('own', () => {
  it('reads the property the object carries', () => {
    expect(own({ id: 'cs_x' }, 'id')).toBe('cs_x');
    expect(own({ id: null }, 'id')).toBeNull();
  });

  it('never reads through the prototype chain', () => {
    const inherited = Object.create({ id: 'cs_from_the_prototype' });
    expect(inherited.id).toBe('cs_from_the_prototype');
    expect(own(inherited, 'id')).toBeUndefined();
    expect(own({}, 'toString')).toBeUndefined();
    expect(own({}, 'constructor')).toBeUndefined();
    expect(own({}, '__proto__')).toBeUndefined();
  });

  it('reads a key JSON.parse made out of "__proto__" as the plain data it is', () => {
    const parsed: Record<string, unknown> = JSON.parse('{"__proto__":{"id":"cs_hostile"},"id":"cs_real12"}');
    expect(own(parsed, 'id')).toBe('cs_real12');
    // JSON.parse created an OWN property named "__proto__"; the prototype itself is untouched.
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
    const untouched: Record<string, unknown> = {};
    expect(untouched.id).toBeUndefined();
  });
});

describe('isUnixSeconds', () => {
  it.each([1, 1706745600, 1793448000, 253_402_300_799])('accepts %d', (value) => {
    expect(isUnixSeconds(value)).toBe(true);
  });

  it.each([
    ['zero', 0],
    ['a negative', -1],
    ['a fraction', 1793448000.5],
    ['a millisecond timestamp', 1793448000000],
    ['one second past 9999-12-31', 253_402_300_800],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['a numeric string', '1793448000'],
    ['null', null],
    ['a boolean', true],
    ['an unsafe integer', 2 ** 60],
  ])('refuses %s', (_label, value) => {
    expect(isUnixSeconds(value)).toBe(false);
  });
});

describe('readMetadata', () => {
  it('keeps the string entries of a plain object', () => {
    expect(readMetadata({ purpose: 'ai_credits', order_id: '7c9e6679-7425-40de-944b-e07fc1f90ae7' })).toEqual({
      purpose: 'ai_credits',
      order_id: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    });
  });

  it('answers an empty object for everything that is not an object', () => {
    for (const value of [undefined, null, 'a=b', 7, true, ['a'], [['a', 'b']], () => ({ a: 'b' })]) {
      expect(readMetadata(value)).toEqual({});
    }
  });

  it('drops the values that are not strings, whatever they hold', () => {
    expect(readMetadata({ keep: 'yes', n: 1, b: true, nul: null, o: { x: 'y' }, a: ['z'], u: undefined })).toEqual({ keep: 'yes' });
  });

  it('drops the keys JavaScript itself reads, even when they arrive as plain JSON data', () => {
    const hostile = JSON.parse('{"__proto__":"polluted","constructor":"c","prototype":"p","ok":"fine"}');
    const metadata = readMetadata(hostile);
    expect(metadata).toEqual({ ok: 'fine' });
    expect(Object.keys(metadata)).toEqual(['ok']);
    expect(Object.getPrototypeOf(metadata)).toBe(Object.prototype);
    expect([...UNSAFE_KEYS].sort()).toEqual([...Object.getOwnPropertyNames(Object.prototype), 'prototype'].sort());
  });

  it('drops every name an ordinary object already has: a key must not replace the prototype or shadow a method its reader calls', () => {
    const names = Object.getOwnPropertyNames(Object.prototype);
    expect(names).toEqual(expect.arrayContaining(['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty']));
    const metadata = readMetadata(Object.fromEntries([...names.map((name) => [name, 'x']), ['ok', 'fine']]));
    expect(metadata).toEqual({ ok: 'fine' });
    // What the shadowed names would have broken for whoever reads the map next.
    expect(String(metadata)).toBe('[object Object]');
    expect(`${metadata}`).toBe('[object Object]');
    expect(metadata.hasOwnProperty('ok')).toBe(true);
  });

  it('does not let a key called "__proto__" reach the prototype of a later merge', () => {
    const merged: Record<string, unknown> = Object.assign({}, readMetadata(JSON.parse('{"__proto__":{"admin":"yes"},"a":"b"}')));
    expect(merged.admin).toBeUndefined();
    const untouched: Record<string, unknown> = {};
    expect(untouched.admin).toBeUndefined();
  });

  it('reads nothing from an object whose prototype is not the plain one: that cannot be JSON', () => {
    const inherited = Object.create({ stolen: 'from the prototype' });
    inherited.mine = 'own';
    expect(readMetadata(inherited)).toEqual({});
  });

  it('reads only own entries, even if something has put an enumerable property on Object.prototype', () => {
    // Nothing is asserted while the prototype is polluted: the assertion library would run on it too.
    let seenThroughThePrototype: unknown;
    let seenByOwn: unknown;
    let metadata: Record<string, string> = {};
    Object.defineProperty(Object.prototype, 'polluted', { value: 'by someone else', enumerable: true, configurable: true });
    try {
      const probe: Record<string, unknown> = {};
      seenThroughThePrototype = probe.polluted;
      seenByOwn = own(probe, 'polluted');
      metadata = readMetadata({ mine: 'own' });
    } finally {
      Reflect.deleteProperty(Object.prototype, 'polluted');
    }
    expect(seenThroughThePrototype).toBe('by someone else');
    expect(seenByOwn).toBeUndefined();
    expect(metadata).toEqual({ mine: 'own' });
  });

  it('keeps at most 50 entries: the first 50 that qualify', () => {
    const many: Record<string, string> = {};
    for (let index = 0; index < 120; index += 1) many[`key_${String(index).padStart(3, '0')}`] = `value ${index}`;
    const metadata = readMetadata(many);
    expect(Object.keys(metadata)).toHaveLength(METADATA_LIMITS.maxEntries);
    expect(Object.keys(metadata)[0]).toBe('key_000');
    expect(Object.keys(metadata)[49]).toBe('key_049');
  });

  it('counts only what it keeps towards the 50', () => {
    const mixed: Record<string, unknown> = {};
    for (let index = 0; index < 30; index += 1) mixed[`bad_${index}`] = index;
    for (let index = 0; index < 60; index += 1) mixed[`good_${index}`] = 'x';
    expect(Object.keys(readMetadata(mixed))).toHaveLength(50);
  });

  it('drops a key over 40 characters and a value over 500 instead of cutting them', () => {
    const metadata = readMetadata({
      [`k${'x'.repeat(39)}`]: 'forty is fine',
      [`k${'x'.repeat(40)}`]: 'forty-one is not',
      long: 'v'.repeat(501),
      edge: 'v'.repeat(500),
      '': 'an empty key',
    });
    expect(Object.keys(metadata)).toEqual([`k${'x'.repeat(39)}`, 'edge']);
    expect(metadata.edge).toHaveLength(500);
  });

  it('keeps an empty value: it is a string, and the caller decides what it means', () => {
    expect(readMetadata({ note: '' })).toEqual({ note: '' });
  });

  it('survives a hostile megabyte object without keeping more than 50', () => {
    const huge: Record<string, string> = {};
    for (let index = 0; index < 20_000; index += 1) huge[`k${index}`] = 'v';
    expect(Object.keys(readMetadata(huge))).toHaveLength(50);
  });
});
