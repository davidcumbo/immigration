import { describe, expect, it } from 'vitest';
import {
  cleanRoutePhrase, contentTagsErrorFrom, hashtagsError, parseHashtags, routePhraseError,
} from './contentTags';

describe('hashtags — the author\'s own words, checked like the database does', () => {
  it('accepts any words, with or without "#", separated by spaces or commas', () => {
    expect(parseHashtags('#Portugal #emigrar, trabalho  #São-Tomé #visto_2026').tags)
      .toEqual(['Portugal', 'emigrar', 'trabalho', 'São-Tomé', 'visto_2026']);
  });

  it('drops repeats regardless of case and accents', () => {
    expect(parseHashtags('#Emigração #emigracao #EMIGRAÇÃO').tags).toEqual(['Emigração']);
  });

  it('requires at least one, allows at most ten', () => {
    expect(hashtagsError('')).toBe('paths_hashtags_required');
    expect(hashtagsError('   #  ')).toBe('paths_hashtags_required');
    expect(hashtagsError(Array.from({ length: 11 }, (_, i) => `#tag${i}`).join(' '))).toBe('paths_hashtags_too_many');
    expect(hashtagsError(Array.from({ length: 10 }, (_, i) => `#tag${i}`).join(' '))).toBeNull();
  });

  it('refuses links, markup and one-letter tags', () => {
    expect(hashtagsError('#ok <script>')).toBe('paths_hashtags_invalid');
    expect(hashtagsError('#ok https://evil.example')).toBe('paths_hashtags_invalid');
    expect(hashtagsError('#a')).toBe('paths_hashtags_invalid');
    expect(hashtagsError('#-x')).toBe('paths_hashtags_invalid');
  });
});

describe('direction phrase', () => {
  it('is required and bounded', () => {
    expect(routePhraseError('')).toBe('paths_route_required');
    expect(routePhraseError('PT')).toBe('paths_route_too_short');
    expect(routePhraseError('x'.repeat(121))).toBe('paths_route_too_long');
    expect(routePhraseError('de Angola para Portugal')).toBeNull();
    expect(routePhraseError('da França para a República Democrática do Congo')).toBeNull();
  });

  it('refuses links and markup', () => {
    expect(routePhraseError('veja www.site.com')).toBe('paths_route_invalid');
    expect(routePhraseError('de <b>Angola</b>')).toBe('paths_route_invalid');
  });

  it('collapses whitespace like the database', () => {
    expect(cleanRoutePhrase('  de   Angola\n para Portugal ')).toBe('de Angola para Portugal');
  });
});

describe('server error codes', () => {
  it('finds the code in a PostgREST error message', () => {
    expect(contentTagsErrorFrom({ message: 'paths_hashtags_required' })).toBe('paths_hashtags_required');
    expect(contentTagsErrorFrom({ message: 'other' })).toBeNull();
    expect(contentTagsErrorFrom(null)).toBeNull();
  });
});
