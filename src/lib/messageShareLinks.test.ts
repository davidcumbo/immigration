import { describe, expect, it } from 'vitest';
import {
  encodeForwardedMessage,
  FORWARD_MARKER_START,
  parseForwardedMessage,
  parseSolePostShare,
  splitPostShareLinks,
} from './messageShareLinks';

const ORIGIN = 'https://immitrip.com';
const POST_ID = '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc';

describe('parseSolePostShare', () => {
  it('accepts an absolute platform post URL as the whole body', () => {
    expect(parseSolePostShare(`${ORIGIN}/post/${POST_ID}`, ORIGIN)).toEqual({
      postId: POST_ID,
      href: `/post/${POST_ID}`,
    });
  });

  it('accepts a trailing slash and rejects other hosts or paths', () => {
    expect(parseSolePostShare(`${ORIGIN}/post/${POST_ID}/`, ORIGIN)?.postId).toBe(POST_ID);
    expect(parseSolePostShare(`https://evil.example/post/${POST_ID}`, ORIGIN)).toBeNull();
    expect(parseSolePostShare(`${ORIGIN}/posts/${POST_ID}`, ORIGIN)).toBeNull();
    expect(parseSolePostShare(`see ${ORIGIN}/post/${POST_ID}`, ORIGIN)).toBeNull();
  });
});

describe('splitPostShareLinks', () => {
  it('keeps surrounding text and extracts post links', () => {
    const parts = splitPostShareLinks(`Olá ${ORIGIN}/post/${POST_ID} ok`, ORIGIN);
    expect(parts).toEqual([
      { kind: 'text', value: 'Olá ' },
      { kind: 'post', value: `${ORIGIN}/post/${POST_ID}`, postId: POST_ID, href: `/post/${POST_ID}` },
      { kind: 'text', value: ' ok' },
    ]);
  });
});

describe('forwarded message marker', () => {
  it('round-trips encode/parse without showing a second wrap', () => {
    const once = encodeForwardedMessage('Oi');
    expect(once.startsWith(FORWARD_MARKER_START)).toBe(true);
    expect(parseForwardedMessage(once)).toEqual({ forwarded: true, body: 'Oi' });
    expect(encodeForwardedMessage(once)).toBe(once);
  });

  it('leaves ordinary text alone', () => {
    expect(parseForwardedMessage('Oi')).toEqual({ forwarded: false, body: 'Oi' });
  });
});
