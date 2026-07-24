import { describe, it, expect } from 'vitest';
import { cn, getYouTubeId, getYouTubeEmbedUrl, extractYouTubeUrl } from './utils';

describe('cn', () => {
  it('joins class names', () => {
    expect(cn('a', 'b')).toBe('a b');
  });
  it('drops falsy values', () => {
    expect(cn('a', false && 'b', undefined, null, 'c')).toBe('a c');
  });
  it('de-duplicates conflicting Tailwind classes (last wins)', () => {
    expect(cn('p-2', 'p-4')).toBe('p-4');
  });
});

describe('getYouTubeId', () => {
  it('parses standard watch URLs', () => {
    expect(getYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });
  it('parses youtu.be short URLs', () => {
    expect(getYouTubeId('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });
  it('parses shorts URLs', () => {
    expect(getYouTubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });
  it('returns null for non-YouTube input', () => {
    expect(getYouTubeId('https://example.com/video')).toBeNull();
    expect(getYouTubeId('')).toBeNull();
  });
});

describe('getYouTubeEmbedUrl', () => {
  it('builds an embed URL from a short link', () => {
    expect(getYouTubeEmbedUrl('https://youtu.be/dQw4w9WgXcQ')).toBe(
      'https://www.youtube.com/embed/dQw4w9WgXcQ'
    );
  });
});

describe('extractYouTubeUrl', () => {
  it('finds a YouTube URL inside a block of text', () => {
    expect(extractYouTubeUrl('watch this https://youtu.be/dQw4w9WgXcQ it is great')).toBe(
      'https://youtu.be/dQw4w9WgXcQ'
    );
  });
  it('returns null when there is no YouTube link', () => {
    expect(extractYouTubeUrl('no links here at all')).toBeNull();
  });
});
