import { describe, expect, it } from 'vitest';
import {
  applyMentionAtCaret,
  filterMentionCandidates,
  mentionQueryAtCaret,
  mentionSegments,
  resolveMentionIds,
  type MentionCandidate,
} from './commentMentions';

const people: MentionCandidate[] = [
  { id: '1', username: 'maria', fullName: 'Maria Silva', avatarUrl: '' },
  { id: '2', username: 'mario', fullName: 'Mário Costa', avatarUrl: '' },
  { id: '3', username: 'ana', fullName: 'Ana', avatarUrl: '' },
];

describe('commentMentions', () => {
  it('detects an @query at the caret', () => {
    expect(mentionQueryAtCaret('oi @ma', 6)).toEqual({ query: 'ma', start: 3, end: 6 });
    expect(mentionQueryAtCaret('oi @', 4)).toEqual({ query: '', start: 3, end: 4 });
    expect(mentionQueryAtCaret('oi maria', 8)).toBeNull();
    expect(mentionQueryAtCaret('a@b', 3)).toBeNull();
  });

  it('filters locally by username prefix without network', () => {
    expect(filterMentionCandidates(people, 'mar').map((c) => c.username)).toEqual(['maria', 'mario']);
    expect(filterMentionCandidates(people, 'ana').map((c) => c.username)).toEqual(['ana']);
  });

  it('applies a mention and advances the caret', () => {
    const next = applyMentionAtCaret('oi @ma', 6, 'maria');
    expect(next.text).toBe('oi @maria ');
    expect(next.caret).toBe('oi @maria '.length);
  });

  it('resolves at most five mention ids from local map', () => {
    const map = new Map(people.map((p) => [p.username.toLowerCase(), p]));
    expect(resolveMentionIds('hey @maria and @ana', map)).toEqual(['1', '3']);
    expect(resolveMentionIds('nope @ghost', map)).toEqual([]);
  });

  it('splits text into mention segments for rendering', () => {
    const segs = mentionSegments('oi @maria!', [
      { userId: '1', username: 'maria' },
    ]);
    expect(segs).toEqual([
      { kind: 'text', value: 'oi ' },
      { kind: 'mention', value: '@maria', userId: '1', username: 'maria' },
      { kind: 'text', value: '!' },
    ]);
  });
});
