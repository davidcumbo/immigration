import { describe, expect, it } from 'vitest';
import { hashtagSearchPath, hashtagSegments, richTextSegments } from './textHighlights';

describe('textHighlights', () => {
  it('highlights #hashtags in pink-ready segments', () => {
    expect(hashtagSegments('visto #Portugal e #emigrar!')).toEqual([
      { kind: 'text', value: 'visto ' },
      { kind: 'hashtag', value: '#Portugal', tag: 'Portugal' },
      { kind: 'text', value: ' e ' },
      { kind: 'hashtag', value: '#emigrar', tag: 'emigrar' },
      { kind: 'text', value: '!' },
    ]);
  });

  it('ignores lone # and one-letter tags', () => {
    expect(hashtagSegments('price #1 and # a')).toEqual([
      { kind: 'text', value: 'price #1 and # a' },
    ]);
  });

  it('keeps @mentions and still paints #tags', () => {
    const segs = richTextSegments('oi @maria vê #Lisboa', [
      { userId: '1', username: 'maria' },
    ]);
    expect(segs).toEqual([
      { kind: 'text', value: 'oi ' },
      { kind: 'mention', value: '@maria', userId: '1', username: 'maria' },
      { kind: 'text', value: ' vê ' },
      { kind: 'hashtag', value: '#Lisboa', tag: 'Lisboa' },
    ]);
  });

  it('builds a search path for a tag', () => {
    expect(hashtagSearchPath('Portugal')).toBe(`/search?q=${encodeURIComponent('#Portugal')}`);
  });
});
