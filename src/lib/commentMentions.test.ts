import { describe, expect, it } from 'vitest';
import {
  applyMentionAtCaret,
  commentIdFromSearch,
  filterMentionCandidates,
  mentionHandle,
  mentionNotificationPath,
  messageIdFromSearch,
  messageMentionNotificationPath,
  mentionQueryAtCaret,
  mentionSegments,
  mentionsForDisplay,
  resolveMentionIds,
  resolveMentionRefs,
  uniquifyMentionHandles,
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

  it('derives @handles from email / spaced / empty usernames', () => {
    expect(mentionHandle({ id: 'a', username: 'maria', fullName: 'Maria' })).toBe('maria');
    expect(mentionHandle({ id: 'b', username: 'kianzambiv@gmail.com', fullName: 'Valdino' })).toBe('kianzambiv');
    expect(mentionHandle({ id: 'c', username: 'Janeth CUMBO', fullName: 'Janeth Bekombe' })).toBe('janeth_cumbo');
    expect(mentionHandle({ id: 'd', username: null, fullName: 'Jeremias Jr' })).toBe('jeremias_jr');
  });

  it('uniquifies colliding handles', () => {
    const rows = uniquifyMentionHandles([
      { id: '11111111-1111-1111-1111-111111111111', username: 'ana', fullName: 'A', avatarUrl: '' },
      { id: '22222222-2222-2222-2222-222222222222', username: 'ana', fullName: 'B', avatarUrl: '' },
    ]);
    expect(rows[0].username).toBe('ana');
    expect(rows[1].username).not.toBe('ana');
    expect(rows[1].username.startsWith('ana_')).toBe(true);
  });

  it('builds a notification path that pins the exact comment', () => {
    const post = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const comment = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    expect(mentionNotificationPath('post', post, comment)).toBe(`/post/${post}?comment=${comment}`);
    expect(mentionNotificationPath('short', post, comment)).toBe(`/shorts/${post}?comment=${comment}`);
    expect(mentionNotificationPath('story', post, comment)).toBeNull();
    expect(commentIdFromSearch(comment)).toBe(comment);
    expect(commentIdFromSearch('nope')).toBeNull();
  });

  it('builds a group-chat mention path that pins the message', () => {
    const group = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const message = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    expect(messageMentionNotificationPath(group, message)).toBe(
      `/chat-group/${group}?message=${message}`,
    );
    expect(messageIdFromSearch(message)).toBe(message);
    expect(messageIdFromSearch('nope')).toBeNull();
  });

  it('paints @ from candidates when message_mentions are not attached yet', () => {
    const byUsername = new Map(people.map((p) => [p.username.toLowerCase(), p]));
    expect(resolveMentionRefs('oi @maria', byUsername)).toEqual([
      { userId: '1', username: 'maria' },
    ]);
    expect(mentionsForDisplay('oi @maria', undefined, byUsername)).toEqual([
      { userId: '1', username: 'maria' },
    ]);
    expect(
      mentionsForDisplay('oi @maria', [{ userId: '1', username: 'maria' }], byUsername),
    ).toEqual([{ userId: '1', username: 'maria' }]);
  });
});
