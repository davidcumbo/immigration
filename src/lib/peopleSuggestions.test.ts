// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markPeopleSuggestionsSeen, normalizePeopleSuggestions, readPeopleSuggestionsSeen } from './peopleSuggestions';
import { suggestionDay } from './suggestionDay';

beforeEach(() => { sessionStorage.clear(); vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 8, 28, 0)); });
afterEach(() => vi.useRealTimers());

describe('people suggestion exposure', () => {
  it('records when each viewer was last shown the rail, independently (the discovery mix reads it)', () => {
    expect(readPeopleSuggestionsSeen(undefined)).toBe(0);
    expect(readPeopleSuggestionsSeen('alice')).toBe(0);
    markPeopleSuggestionsSeen('alice');
    expect(readPeopleSuggestionsSeen('alice')).toBe(Date.now());
    expect(readPeopleSuggestionsSeen('bob')).toBe(0);
  });
});

describe('safe suggestion projection', () => {
  it('removes self, duplicates and incomplete profiles and rejects unsafe avatars', () => {
    const item = { id: 'other', reason: 'discovery' as const, score: 1, display: { fullName: 'Ana‮', avatarUrl: 'javascript:alert(1)' } };
    expect(normalizePeopleSuggestions([
      { ...item, id: 'viewer' }, item, item,
      { ...item, id: 'empty', display: {} },
      { ...item, id: 'missing', display: undefined },
    ], 'viewer')).toEqual([{
      id: 'other', name: 'Ana', avatarUrl: undefined, reason: 'discovery',
      proofCount: 0, proofAvatars: [],
    }]);
  });
  it('uses a username fallback and preserves safe profile media paths', () => {
    expect(normalizePeopleSuggestions([{ id: 'other', score: 1, reason: 'recent',
      display: { username: 'ana', avatarUrl: '/profile-media/avatar.webp' },
    }], 'viewer')[0]).toMatchObject({ name: 'ana', avatarUrl: '/profile-media/avatar.webp' });
  });
  it('drops platform-internal / email-shell fixtures (creator-explorer-verify, @himmih.internal)', () => {
    expect(normalizePeopleSuggestions([
      {
        id: 'verify', score: 1, reason: 'popular',
        display: { username: 'creator-explorer-verify-8e9f969df3fb@himmih.internal' },
      },
      {
        id: 'verify2', score: 1, reason: 'popular',
        display: { fullName: 'creator-explorer-verify@himmih.internal', username: 'x' },
      },
      {
        id: 'email-only', score: 1, reason: 'discovery',
        display: { username: 'someone@gmail.com' },
      },
      {
        id: 'ok', score: 1, reason: 'discovery',
        display: { fullName: 'Janeth Bekombe', username: 'janeth' },
      },
    ], 'viewer').map((p) => p.id)).toEqual(['ok']);
  });
});

describe('the discovery day', () => {
  it('uses calendar boundaries, not a rolling last-24-hours window', () => {
    const { start, end } = suggestionDay(new Date(2026, 8, 28, 19, 30).getTime());
    expect(new Date(start)).toEqual(new Date(2026, 8, 28, 0));
    expect(new Date(end)).toEqual(new Date(2026, 8, 29, 0));
  });
});
