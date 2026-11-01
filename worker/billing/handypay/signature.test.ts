import { createHmac, timingSafeEqual } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HANDYPAY_SIGNATURE_HEADER, verifyHandyPaySignature } from './signature';

/**
 * The signature test vectors of the contract notes (01-contract.md section 6), copied byte for byte.
 * Their secrets are fabricated strings, not credentials. Every digest below was recomputed with
 * node:crypto when these constants were written; each test re-derives it again as an oracle.
 */
const VECTORS = {
  V1: {
    secret: 'hp-test-vector-secret-1-NOT-A-REAL-SECRET',
    bytes: 415,
    header: 'sha256=27347594d9df8b0f5871a09ed181219b6421613bcb44ff63fc007ee42e8217be',
    body: "{\"id\":\"evt_vec000000000000000001\",\"type\":\"checkout.session.completed\",\"created\":1793448000,\"data\":{\"object\":{\"id\":\"cs_test_vec00000000000000000000000000000000000000000000000001\",\"url\":null,\"status\":\"complete\",\"payment_status\":\"paid\",\"amount_total\":1999,\"currency\":\"usd\",\"customer\":null,\"subscription\":null,\"metadata\":{\"purpose\":\"ai_credits\",\"order_id\":\"7c9e6679-7425-40de-944b-e07fc1f90ae7\"},\"created\":1793447000}}}",
  },
  // Multi-byte UTF-8: 2-, 3- and 4-byte sequences, sent raw.
  V2: {
    secret: 'hp-test-vector-secret-1-NOT-A-REAL-SECRET',
    bytes: 406,
    header: 'sha256=d84f7f7614a143d86c3a711e6d039401a4b6fcd691f40014c58cfe91148b126b',
    body: "{\"id\":\"evt_vec000000000000000002\",\"type\":\"checkout.session.completed\",\"created\":1793448060,\"data\":{\"id\":\"cs_test_vec00000000000000000000000000000000000000000000000002\",\"url\":null,\"status\":\"complete\",\"payment_status\":\"paid\",\"amount_total\":4999,\"currency\":\"usd\",\"customer\":null,\"subscription\":null,\"metadata\":{\"purpose\":\"ai_credits\",\"buyer\":\"Zoë Ávila – São Paulo 日本語 💳\"},\"created\":1793447060}}",
  },
  // V1 plus one trailing line feed.
  V3: {
    secret: 'hp-test-vector-secret-1-NOT-A-REAL-SECRET',
    bytes: 416,
    header: 'sha256=022586267e5cf0f8d4dd99fa630216f4310fa43779444b9efa57159891f7354e',
    body: "{\"id\":\"evt_vec000000000000000001\",\"type\":\"checkout.session.completed\",\"created\":1793448000,\"data\":{\"object\":{\"id\":\"cs_test_vec00000000000000000000000000000000000000000000000001\",\"url\":null,\"status\":\"complete\",\"payment_status\":\"paid\",\"amount_total\":1999,\"currency\":\"usd\",\"customer\":null,\"subscription\":null,\"metadata\":{\"purpose\":\"ai_credits\",\"order_id\":\"7c9e6679-7425-40de-944b-e07fc1f90ae7\"},\"created\":1793447000}}}\n",
  },
  // Pretty-printed with a trailing line feed, under the other secret.
  V4: {
    secret: 'hp-test-vector-secret-2-NOT-A-REAL-SECRET',
    bytes: 554,
    header: 'sha256=b1b113f3b8b98981f5e5e0d748b80e57f31b5d8f71f11e5f618a75378bbb1cf4',
    body: "{\n  \"id\": \"evt_vec000000000000000001\",\n  \"type\": \"checkout.session.completed\",\n  \"created\": 1793448000,\n  \"data\": {\n    \"object\": {\n      \"id\": \"cs_test_vec00000000000000000000000000000000000000000000000001\",\n      \"url\": null,\n      \"status\": \"complete\",\n      \"payment_status\": \"paid\",\n      \"amount_total\": 1999,\n      \"currency\": \"usd\",\n      \"customer\": null,\n      \"subscription\": null,\n      \"metadata\": {\n        \"purpose\": \"ai_credits\",\n        \"order_id\": \"7c9e6679-7425-40de-944b-e07fc1f90ae7\"\n      },\n      \"created\": 1793447000\n    }\n  }\n}\n",
  },
  // V1 behind a UTF-8 byte-order mark: Request.text() would strip it and break the HMAC.
  V5: {
    secret: 'hp-test-vector-secret-1-NOT-A-REAL-SECRET',
    bytes: 418,
    header: 'sha256=eb468f6e7dbc4b3383b834faa8ddfad5a1695037b8c1e3b86862da25f6dc6e28',
    body: "﻿{\"id\":\"evt_vec000000000000000001\",\"type\":\"checkout.session.completed\",\"created\":1793448000,\"data\":{\"object\":{\"id\":\"cs_test_vec00000000000000000000000000000000000000000000000001\",\"url\":null,\"status\":\"complete\",\"payment_status\":\"paid\",\"amount_total\":1999,\"currency\":\"usd\",\"customer\":null,\"subscription\":null,\"metadata\":{\"purpose\":\"ai_credits\",\"order_id\":\"7c9e6679-7425-40de-944b-e07fc1f90ae7\"},\"created\":1793447000}}}",
  },
  // The same JSON value as V2 with every non-ASCII character written as a \uXXXX escape: other bytes, other signature.
  V2b: {
    secret: 'hp-test-vector-secret-1-NOT-A-REAL-SECRET',
    bytes: 438,
    header: 'sha256=05a8fc264cb9eade5cef5d3f7d717f427b30b4df35449f80a893a7510ed4c5fe',
    body: "{\"id\":\"evt_vec000000000000000002\",\"type\":\"checkout.session.completed\",\"created\":1793448060,\"data\":{\"id\":\"cs_test_vec00000000000000000000000000000000000000000000000002\",\"url\":null,\"status\":\"complete\",\"payment_status\":\"paid\",\"amount_total\":4999,\"currency\":\"usd\",\"customer\":null,\"subscription\":null,\"metadata\":{\"purpose\":\"ai_credits\",\"buyer\":\"Zo\\u00eb \\u00c1vila \\u2013 S\\u00e3o Paulo \\u65e5\\u672c\\u8a9e \\ud83d\\udcb3\"},\"created\":1793447060}}",
  },
} as const;

const SECRET_1 = VECTORS.V1.secret;
const SECRET_2 = VECTORS.V4.secret;
const encode = (text: string) => new TextEncoder().encode(text);
const bytesOf = (name: keyof typeof VECTORS) => encode(VECTORS[name].body);

/** The independent oracle: node's own HMAC. */
function nodeHeader(secret: string, body: Uint8Array): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

/** A small seeded generator, so the "random" bodies are the same on every run. */
function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the documented vectors', () => {
  it.each(Object.keys(VECTORS) as (keyof typeof VECTORS)[])('%s verifies, byte for byte', async (name) => {
    const vector = VECTORS[name];
    const body = bytesOf(name);
    expect(body.byteLength).toBe(vector.bytes);
    expect(nodeHeader(vector.secret, body)).toBe(vector.header);
    expect(await verifyHandyPaySignature(body, vector.header, [vector.secret])).toBe(true);
  });

  it('verifies the same bytes held as an ArrayBuffer', async () => {
    const body = bytesOf('V2');
    const buffer = body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength);
    expect(await verifyHandyPaySignature(buffer, VECTORS.V2.header, [SECRET_1])).toBe(true);
  });

  it('verifies a view into a bigger buffer by its own bytes only, not by the whole backing store', async () => {
    const body = bytesOf('V1');
    const backing = new Uint8Array(body.byteLength + 20).fill(0x2e);
    backing.set(body, 7);
    const view = backing.subarray(7, 7 + body.byteLength);
    expect(view.byteOffset).toBe(7);
    expect(await verifyHandyPaySignature(view, VECTORS.V1.header, [SECRET_1])).toBe(true);
    expect(await verifyHandyPaySignature(backing, VECTORS.V1.header, [SECRET_1])).toBe(false);
  });

  it('accepts a Node Buffer, which is a Uint8Array', async () => {
    expect(await verifyHandyPaySignature(Buffer.from(VECTORS.V3.body, 'utf8'), VECTORS.V3.header, [SECRET_1])).toBe(true);
  });

  it('names the header HandyPay signs with', () => {
    expect(HANDYPAY_SIGNATURE_HEADER).toBe('X-HandyPay-Signature');
  });
});

describe('equal JSON, different bytes, different signatures', () => {
  it('a trailing newline, a byte-order mark and a \\u escape each break the other vector\'s header', async () => {
    // N2: V1's header against V3's body (one LF more).
    expect(await verifyHandyPaySignature(bytesOf('V3'), VECTORS.V1.header, [SECRET_1])).toBe(false);
    // N12: V5's header against V1's body (no BOM).
    expect(await verifyHandyPaySignature(bytesOf('V1'), VECTORS.V5.header, [SECRET_1])).toBe(false);
    // V2b is V2 with escapes: V2's header must not verify it, nor the reverse.
    expect(await verifyHandyPaySignature(bytesOf('V2b'), VECTORS.V2.header, [SECRET_1])).toBe(false);
    expect(await verifyHandyPaySignature(bytesOf('V2'), VECTORS.V2b.header, [SECRET_1])).toBe(false);
  });

  it('the trap this module avoids: decoding the body to text and encoding it again is not the signed byte string', async () => {
    const withBom = bytesOf('V5');
    const throughText = encode(new TextDecoder().decode(withBom));
    expect(throughText.byteLength).toBe(withBom.byteLength - 3);
    expect(await verifyHandyPaySignature(throughText, VECTORS.V5.header, [SECRET_1])).toBe(false);
    expect(await verifyHandyPaySignature(withBom, VECTORS.V5.header, [SECRET_1])).toBe(true);

    // Invalid UTF-8 comes back as U+FFFD, a different byte string altogether.
    const invalid = Uint8Array.from([0x7b, 0xff, 0xfe, 0x80, 0x7d]);
    const header = nodeHeader(SECRET_1, invalid);
    expect(await verifyHandyPaySignature(invalid, header, [SECRET_1])).toBe(true);
    expect(await verifyHandyPaySignature(encode(new TextDecoder().decode(invalid)), header, [SECRET_1])).toBe(false);
  });
});

describe('what must be refused', () => {
  const body = () => bytesOf('V1');
  const hex = VECTORS.V1.header.slice('sha256='.length);

  it('N1: a body changed by one byte (amount_total 1999 -> 1998)', async () => {
    const changed = encode(VECTORS.V1.body.replace('"amount_total":1999', '"amount_total":1998'));
    expect(changed.byteLength).toBe(body().byteLength);
    expect(await verifyHandyPaySignature(changed, VECTORS.V1.header, [SECRET_1])).toBe(false);
  });

  it('N3: the wrong secret', async () => {
    expect(await verifyHandyPaySignature(body(), VECTORS.V1.header, [SECRET_2])).toBe(false);
  });

  it.each([
    ['N4: the hex without the sha256= prefix', hex],
    ['N5: the prefix in capitals', `SHA256=${hex}`],
    ['a mixed-case prefix', `Sha256=${hex}`],
    ['N6: 63 hex characters', `sha256=${hex.slice(0, 63)}`],
    ['N7: 65 hex characters', `sha256=${hex}0`],
    ['N8: a non-hex character in the digest', `sha256=${hex.slice(0, 63)}g`],
    ['N9: the last digit flipped (valid shape, wrong digest)', `sha256=${hex.slice(0, 63)}${hex.endsWith('0') ? '1' : '0'}`],
    ['N10: an empty header', ''],
    ['N11: another algorithm (sha1=, 40 hex)', `sha1=${hex.slice(0, 40)}`],
    ['the prefix alone', 'sha256='],
    ['a space after the equals sign', `sha256= ${hex}`],
    ['a leading space', ` sha256=${hex}`],
    ['a trailing space', `sha256=${hex} `],
    ['a trailing newline', `sha256=${hex}\n`],
    ['two signatures in one header', `sha256=${hex},sha256=${hex}`],
    ['a versioned scheme (v1=)', `v1=${hex}`],
    ['base64 instead of hex', `sha256=${Buffer.from(hex, 'hex').toString('base64')}`],
    ['full-width hex digits', `sha256=${hex.replace(/[0-9]/g, (digit) => String.fromCharCode(0xff10 + Number(digit)))}`],
  ])('%s', async (_label, header) => {
    expect(await verifyHandyPaySignature(body(), header, [SECRET_1])).toBe(false);
  });

  it('P1: upper-case hex digits are accepted, as the vendor\'s own verifier accepts them', async () => {
    expect(await verifyHandyPaySignature(body(), `sha256=${hex.toUpperCase()}`, [SECRET_1])).toBe(true);
    const mixed = hex
      .split('')
      .map((digit, index) => (index % 2 === 0 ? digit.toUpperCase() : digit))
      .join('');
    expect(await verifyHandyPaySignature(body(), `sha256=${mixed}`, [SECRET_1])).toBe(true);
  });

  it('a signature made over nothing does not verify a body', async () => {
    expect(await verifyHandyPaySignature(body(), nodeHeader(SECRET_1, new Uint8Array(0)), [SECRET_1])).toBe(false);
  });

  it('an empty body verifies only against its own signature', async () => {
    const empty = new Uint8Array(0);
    expect(await verifyHandyPaySignature(empty, nodeHeader(SECRET_1, empty), [SECRET_1])).toBe(true);
    expect(await verifyHandyPaySignature(empty, VECTORS.V1.header, [SECRET_1])).toBe(false);
  });
});

describe('secret rotation', () => {
  const body = () => bytesOf('V1');
  const CURRENT = 'hp-test-current-secret-NOT-A-REAL-SECRET';
  const PREVIOUS = 'hp-test-previous-secret-NOT-A-REAL-SECRET';

  it('accepts a signature made with any configured secret, in either order', async () => {
    const withCurrent = nodeHeader(CURRENT, body());
    const withPrevious = nodeHeader(PREVIOUS, body());
    expect(await verifyHandyPaySignature(body(), withCurrent, [CURRENT, PREVIOUS])).toBe(true);
    expect(await verifyHandyPaySignature(body(), withPrevious, [CURRENT, PREVIOUS])).toBe(true);
    expect(await verifyHandyPaySignature(body(), withPrevious, [PREVIOUS, CURRENT])).toBe(true);
    expect(await verifyHandyPaySignature(body(), withCurrent, [PREVIOUS])).toBe(false);
  });

  it('refuses a signature made with a secret that is not configured', async () => {
    expect(await verifyHandyPaySignature(body(), nodeHeader('hp-test-someone-else-NOT-A-REAL-SECRET', body()), [CURRENT, PREVIOUS])).toBe(false);
  });

  it('uses the secret exactly as given: no trimming, no case folding, no decoding', async () => {
    const header = nodeHeader('secret', body());
    expect(await verifyHandyPaySignature(body(), header, ['secret'])).toBe(true);
    expect(await verifyHandyPaySignature(body(), header, [' secret'])).toBe(false);
    expect(await verifyHandyPaySignature(body(), header, ['secret\n'])).toBe(false);
    expect(await verifyHandyPaySignature(body(), header, ['SECRET'])).toBe(false);
    // A secret that happens to be valid base64 or hex is still just its own UTF-8 bytes.
    const hexLooking = '73656372657400ff';
    expect(await verifyHandyPaySignature(body(), nodeHeader(hexLooking, body()), [hexLooking])).toBe(true);
    expect(await verifyHandyPaySignature(body(), nodeHeader(hexLooking, body()), ['secret'])).toBe(false);
  });

  it('verifies a secret with multi-byte characters by its UTF-8 bytes', async () => {
    const secret = 'segredo-ção-日本-NOT-A-REAL-SECRET';
    expect(await verifyHandyPaySignature(body(), nodeHeader(secret, body()), [secret])).toBe(true);
  });

  it('refuses everything when there is no secret', async () => {
    expect(await verifyHandyPaySignature(body(), VECTORS.V1.header, [])).toBe(false);
  });

  it('never lets an empty key verify anything: an empty key is public knowledge', async () => {
    const forged = nodeHeader('', body());
    expect(await verifyHandyPaySignature(body(), forged, [''])).toBe(false);
    expect(await verifyHandyPaySignature(body(), forged, ['', ''])).toBe(false);
    // ... and it does not stop a later, real secret from being tried.
    expect(await verifyHandyPaySignature(body(), VECTORS.V1.header, ['', SECRET_1])).toBe(true);
  });
});

describe('never throws', () => {
  const body = () => bytesOf('V1');
  const header = VECTORS.V1.header;

  it.each([
    ['a null header', null],
    ['an undefined header', undefined],
    ['a number for a header', 12345],
    ['an object for a header', { toString: () => header }],
    ['an array for a header', [header]],
  ])('%s', async (_label, value) => {
    // @ts-expect-error deliberately the wrong type
    await expect(verifyHandyPaySignature(body(), value, [SECRET_1])).resolves.toBe(false);
  });

  it.each([
    ['a string body', VECTORS.V1.body],
    ['a null body', null],
    ['an undefined body', undefined],
    ['a number body', 7],
    ['a plain object body', { length: 3 }],
  ])('%s', async (_label, value) => {
    // @ts-expect-error deliberately the wrong type
    await expect(verifyHandyPaySignature(value, header, [SECRET_1])).resolves.toBe(false);
  });

  it.each([
    ['a bare string, which would iterate as one-character secrets', SECRET_1],
    ['null', null],
    ['undefined', undefined],
    ['a number', 5],
    ['an object', { 0: SECRET_1, length: 1 }],
  ])('secrets given as %s', async (_label, value) => {
    // @ts-expect-error deliberately the wrong type
    await expect(verifyHandyPaySignature(body(), header, value)).resolves.toBe(false);
  });

  it('refuses a bare string for the list even when its one character IS the key', async () => {
    // for..of over "k" yields "k": without the list check this string would pass for ["k"].
    // @ts-expect-error deliberately the wrong type
    await expect(verifyHandyPaySignature(body(), nodeHeader('k', body()), 'k')).resolves.toBe(false);
    await expect(verifyHandyPaySignature(body(), nodeHeader('k', body()), ['k'])).resolves.toBe(true);
  });

  it('skips list entries that are not strings and still tries the others', async () => {
    // @ts-expect-error deliberately the wrong types in the list
    await expect(verifyHandyPaySignature(body(), header, [null, 42, {}, SECRET_1])).resolves.toBe(true);
    // @ts-expect-error deliberately the wrong types in the list
    await expect(verifyHandyPaySignature(body(), header, [null, 42, {}])).resolves.toBe(false);
  });

  it('refuses a hostile header without parsing it at length', async () => {
    const started = performance.now();
    await expect(verifyHandyPaySignature(body(), `sha256=${'a'.repeat(5_000_000)}`, [SECRET_1])).resolves.toBe(false);
    await expect(verifyHandyPaySignature(body(), `sha256=${'g'.repeat(64)}`, [SECRET_1])).resolves.toBe(false);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('against the independent oracle', () => {
  it('agrees with node:crypto on 120 seeded random bodies, and fails when any single bit differs', async () => {
    const random = mulberry32(20261031);
    for (let round = 0; round < 120; round += 1) {
      const body = Uint8Array.from({ length: Math.floor(random() * 400) }, () => Math.floor(random() * 256));
      const secret = `hp-test-seeded-secret-${round}-NOT-A-REAL-SECRET`;
      const header = nodeHeader(secret, body);
      expect(await verifyHandyPaySignature(body, header, [secret]), `round ${round}`).toBe(true);

      if (body.byteLength > 0) {
        const tampered = body.slice();
        tampered[Math.floor(random() * tampered.byteLength)] ^= 1 << Math.floor(random() * 8);
        expect(await verifyHandyPaySignature(tampered, header, [secret]), `round ${round} tampered body`).toBe(false);
      }
      const digits = header.slice('sha256='.length).split('');
      const position = Math.floor(random() * 64);
      digits[position] = digits[position] === 'a' ? 'b' : 'a';
      expect(await verifyHandyPaySignature(body, `sha256=${digits.join('')}`, [secret]), `round ${round} tampered digest`).toBe(false);
    }
  });

  it('computes the same bytes node compares in constant time', () => {
    // The oracle itself is sound: node's timing-safe compare accepts the vector's digest.
    const expected = createHmac('sha256', VECTORS.V1.secret).update(bytesOf('V1')).digest();
    const received = Buffer.from(VECTORS.V1.header.slice('sha256='.length), 'hex');
    expect(timingSafeEqual(expected, received)).toBe(true);
  });
});

describe('how it compares', () => {
  it('lets the runtime compare, in constant time, and never signs or compares digests itself', async () => {
    const verify = vi.spyOn(crypto.subtle, 'verify');
    const sign = vi.spyOn(crypto.subtle, 'sign');
    expect(await verifyHandyPaySignature(bytesOf('V1'), VECTORS.V1.header, [SECRET_2, SECRET_1])).toBe(true);
    // One verify per secret tried, and no digest computed by this code at all.
    expect(verify).toHaveBeenCalledTimes(2);
    expect(sign).not.toHaveBeenCalled();
  });

  it('does no cryptography at all for a header that cannot be a signature', async () => {
    const verify = vi.spyOn(crypto.subtle, 'verify');
    const importKey = vi.spyOn(crypto.subtle, 'importKey');
    await verifyHandyPaySignature(bytesOf('V1'), 'sha256=nothex', [SECRET_1]);
    await verifyHandyPaySignature(bytesOf('V1'), null, [SECRET_1]);
    expect(verify).not.toHaveBeenCalled();
    expect(importKey).not.toHaveBeenCalled();
  });
});
