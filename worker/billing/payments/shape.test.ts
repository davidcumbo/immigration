import { describe, expect, it } from 'vitest';
import { eventFixture, signedEvent } from '../handypay/testkit';
import { shapeFingerprint } from './shape';

// The fingerprint is how the first real deliveries tell us what `data` holds without a body ever being
// stored. It may carry key paths and types: never a value, never the content of a string.

describe('shapeFingerprint', () => {
  it('gives the paths and the types of the documented example (shape A)', () => {
    const body = {
      id: 'evt_ZkJDz1ciSvISQtoxYNIg6zSi',
      type: 'checkout.session.completed',
      created: 1793448000,
      data: { object: { id: 'cs_test_bZM1', amount_total: 1999, payment_status: 'paid', metadata: { order_id: '7c9e6679-7425-40de-944b-e07fc1f90ae7' } } },
    };
    expect(shapeFingerprint(body)).toEqual([
      'created:number',
      'data.object.amount_total:number',
      'data.object.id:string',
      'data.object.metadata.order_id:string',
      'data.object.payment_status:string',
      'id:string',
      'type:string',
    ]);
  });

  it('tells shape B (data is the resource) from shape A', () => {
    const flat = shapeFingerprint({ id: 'evt_1', type: 'x', created: 1, data: { id: 'cs_1', amount_total: 5 } });
    expect(flat).toContain('data.id:string');
    expect(flat).not.toContain('data.object.id:string');
  });

  it('names every JSON type', () => {
    expect(shapeFingerprint({ a: 'x', b: 1, c: true, d: null, e: { f: 1 }, g: [1] })).toEqual(['a:string', 'b:number', 'c:boolean', 'd:null', 'e.f:number', 'g[]:number']);
  });

  it('is sorted and does not depend on the order the sender used', () => {
    const one = shapeFingerprint({ z: 1, a: 'x', m: { y: true, b: null } });
    const two = shapeFingerprint({ m: { b: null, y: true }, a: 'x', z: 1 });
    expect(one).toEqual(two);
    expect(one).toEqual([...one].sort());
  });

  it('writes an array as path[] with the union of its element types', () => {
    expect(shapeFingerprint({ items: ['a', 1, 'b', 2] })).toEqual(['items[]:string|number']);
    expect(shapeFingerprint({ items: [null, true] })).toEqual(['items[]:boolean|null']);
  });

  it('walks the objects inside an array under path[]', () => {
    expect(shapeFingerprint({ items: [{ price_id: 'p', quantity: 1 }, { price_id: 'q' }] })).toEqual(['items[].price_id:string', 'items[].quantity:number']);
  });

  it('keeps an empty object and an empty array as leaves of their own type', () => {
    expect(shapeFingerprint({ metadata: {}, tags: [] })).toEqual(['metadata:object', 'tags:array']);
    expect(shapeFingerprint({ rows: [[], {}] })).toEqual(['rows[]:object|array']);
  });

  it('walks nested arrays', () => {
    expect(shapeFingerprint({ grid: [[1, 2], [3]] })).toEqual(['grid[][]:number']);
  });

  it('handles a body that is not an object', () => {
    expect(shapeFingerprint('hello')).toEqual(['$:string']);
    expect(shapeFingerprint(5)).toEqual(['$:number']);
    expect(shapeFingerprint(null)).toEqual(['$:null']);
    expect(shapeFingerprint([1, 'a'])).toEqual(['$[]:string|number']);
    expect(shapeFingerprint({})).toEqual(['$:object']);
    expect(shapeFingerprint(undefined)).toEqual(['$:null']);
  });

  // The mutation "the fingerprint keeps a value" must turn these red.
  describe('never keeps a value', () => {
    const SECRETS = ['ada@example.com', 'Ada Lovelace', '4242424242424242', 'cs_live_secretsession', '+351 912 345 678', 'hunter2-secret', '2026-11-01T12:00:00Z'];

    it('leaves no value of any type in the output', () => {
      const body = {
        customer_email: 'ada@example.com',
        customer_details: { name: 'Ada Lovelace', phone: '+351 912 345 678', card: { last4: '4242424242424242' } },
        data: { object: { id: 'cs_live_secretsession', password: 'hunter2-secret', when: '2026-11-01T12:00:00Z', amount: 1999, paid: true } },
      };
      const output = JSON.stringify(shapeFingerprint(body));
      for (const secret of SECRETS) expect(output).not.toContain(secret);
      expect(output).not.toContain('1999');
      expect(output).not.toContain('true');
    });

    it('leaves no value inside arrays either', () => {
      const output = JSON.stringify(shapeFingerprint({ emails: ['ada@example.com', 'bob@example.com'], numbers: [4242, 4243] }));
      expect(output).not.toContain('example.com');
      expect(output).not.toContain('4242');
    });

    it('only ever emits path:type entries whose type is one of the six', () => {
      const entries = shapeFingerprint(eventFixture('checkout.session.completed'));
      for (const entry of entries) expect(entry).toMatch(/^[A-Za-z0-9_.\-$[\]]+:(?:string|number|boolean|null|object|array)(?:\|(?:string|number|boolean|null|object|array))*$/);
    });

    it('does the same for every event the foundation can produce, in both shapes', async () => {
      for (const shape of ['object', 'flat'] as const) {
        const delivery = await signedEvent('checkout.session.completed', shape);
        const entries = shapeFingerprint(JSON.parse(new TextDecoder().decode(delivery.body)));
        expect(entries.length).toBeGreaterThan(3);
        const output = JSON.stringify(entries);
        expect(output).not.toMatch(/cs_test_|pi_|7c9e6679|evt_/);
      }
    });
  });

  describe('keys are normalised: a sender cannot smuggle text through them', () => {
    it('replaces every character outside [A-Za-z0-9_-] with an underscore', () => {
      // 'é' becomes one underscore and the empty key is written as one: the two merge, which loses nothing a fingerprint needs.
      expect(shapeFingerprint({ 'ada@example.com': 1, 'a b': 2, 'x.y': 3, 'é': 4, '': 5 })).toEqual(['_:number', 'a_b:number', 'ada_example_com:number', 'x_y:number']);
    });

    it('cuts a key at 40 characters', () => {
      const [entry] = shapeFingerprint({ ['k'.repeat(100)]: 1 });
      expect(entry).toBe(`${'k'.repeat(40)}:number`);
    });

    it('cannot forge a path with a dot or a bracket in a key', () => {
      expect(shapeFingerprint({ 'a.b[]': 1 })).toEqual(['a_b__:number']);
    });

    it('does not let a prototype-shaped key change anything', () => {
      const body = JSON.parse('{"__proto__": {"polluted": 1}, "constructor": 2}');
      expect(shapeFingerprint(body)).toEqual(['__proto__.polluted:number', 'constructor:number']);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });
  });

  describe('limits', () => {
    it('stops at depth 8: a deeper container is recorded as itself', () => {
      let body: unknown = 1;
      for (let level = 0; level < 12; level += 1) body = { a: body };
      const [entry] = shapeFingerprint(body);
      expect(entry).toBe('a.a.a.a.a.a.a.a:object');
    });

    it('stops at depth 8 for arrays too', () => {
      let body: unknown = 1;
      for (let level = 0; level < 12; level += 1) body = [body];
      const [entry] = shapeFingerprint(body);
      expect(entry.endsWith(':array')).toBe(true);
      expect(entry.split('[]').length - 1).toBeLessThanOrEqual(8);
    });

    it('keeps at most 300 paths', () => {
      const body = Object.fromEntries(Array.from({ length: 1000 }, (_unused, index) => [`k${String(index).padStart(4, '0')}`, index]));
      const entries = shapeFingerprint(body);
      expect(entries.length).toBeLessThanOrEqual(300);
      expect(entries[0]).toBe('k0000:number');
    });

    it('cuts at the same keys whatever order the sender used', () => {
      const keys = Array.from({ length: 600 }, (_unused, index) => `k${String(index).padStart(4, '0')}`);
      const forward = Object.fromEntries(keys.map((key) => [key, 1]));
      const backward = Object.fromEntries([...keys].reverse().map((key) => [key, 1]));
      expect(shapeFingerprint(forward)).toEqual(shapeFingerprint(backward));
    });

    it('serialises to at most 14 000 characters', () => {
      const body: Record<string, unknown> = {};
      for (let index = 0; index < 300; index += 1) body[`${'long_key_name_'.repeat(2)}${String(index).padStart(3, '0')}`] = { another_long_nested_key_name: { and_one_more_for_good_measure: index } };
      const entries = shapeFingerprint(body);
      expect(JSON.stringify(entries).length).toBeLessThanOrEqual(14_000);
      expect(entries.length).toBeGreaterThan(50);
    });

    it('visits a bounded number of nodes: a body of 20 000 keys is not read 20 000 times', () => {
      let reads = 0;
      const target = Object.fromEntries(Array.from({ length: 20_000 }, (_unused, index) => [`k${index}`, index]));
      const body = new Proxy(target, {
        get(object, key, receiver) {
          if (typeof key === 'string') reads += 1;
          return Reflect.get(object, key, receiver);
        },
      });
      shapeFingerprint(body);
      expect(reads).toBeLessThanOrEqual(5_000);
    });

    it('visits a bounded number of nodes in a list too', () => {
      let reads = 0;
      const body = new Proxy(Array.from({ length: 20_000 }, (_unused, index) => index), {
        get(object, key, receiver) {
          if (typeof key === 'string' && /^\d+$/.test(key)) reads += 1;
          return Reflect.get(object, key, receiver);
        },
      });
      shapeFingerprint({ values: body });
      expect(reads).toBeLessThanOrEqual(5_000);
    });

    it('does a bounded amount of work for a hostile body of many keys and elements', () => {
      const many = Array.from({ length: 200_000 }, (_unused, index) => index);
      const started = Date.now();
      expect(shapeFingerprint({ values: many, ...Object.fromEntries(many.slice(0, 50_000).map((index) => [`k${index}`, index])) }).length).toBeLessThanOrEqual(300);
      expect(Date.now() - started).toBeLessThan(2000);
    });
  });
});
