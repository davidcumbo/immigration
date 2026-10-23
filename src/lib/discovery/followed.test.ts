import { describe, expect, it } from 'vitest';
import { createFollowedTest, isOwnedFeedItem } from './followed';
import { UNKNOWN_DISCOVERY_PROFILE, type DiscoveryProfile } from './types';

const profile: DiscoveryProfile = {
  ...UNKNOWN_DISCOVERY_PROFILE,
  followedUserIds: ['friend'],
  followedBusinessIds: ['page'],
  resolved: true,
};

describe('followed classification', () => {
  const isFollowed = createFollowedTest(profile, 'me');

  it('counts posts from accompanied accounts and the reader themself', () => {
    expect(isFollowed({ type: 'post', id: 'p1', authorUserId: 'friend' })).toBe(true);
    expect(isFollowed({ type: 'post', id: 'p2', authorUserId: 'me' })).toBe(true);
    expect(isFollowed({ type: 'post', id: 'p4', authorUserId: 'stranger' })).toBe(false);
  });

  it('reads a post by its author alone: a specialist’s posts are the person’s (one profile per person)', () => {
    // There is no second kind of author any more. The pages a reader follows are a mirror of
    // the people they accompany, so a page id — followed or not — never decides a post.
    expect(isFollowed({ type: 'post', id: 'p3', authorUserId: 'friend', author: { id: 'page' } })).toBe(true);
    expect(isFollowed({ type: 'post', id: 'p5', authorUserId: 'stranger', author: { id: 'page' } })).toBe(false);
    expect(isFollowed({ type: 'post', id: 'p6', authorUserId: 'stranger', author: { id: 'friend' } })).toBe(false);
  });

  it('reads a story row by its author, however the row carries it', () => {
    expect(isFollowed({ type: 'turismo_group', id: 's1', authorId: 'friend' })).toBe(true);
    expect(isFollowed({ type: 'turismo_group', id: 's2', posts: [{ user_id: 'friend' }] })).toBe(true);
    expect(isFollowed({ type: 'turismo_group', id: 's3', posts: [{ user_id: 'stranger' }] })).toBe(false);
  });

  it('treats journeys like posts and everything ownerless as neither', () => {
    expect(isFollowed({ type: 'turismo_journey', id: 'j', author: { id: 'friend' } })).toBe(true);
    expect(isFollowed({ type: 'event_group', id: 'e' })).toBe(false);
    expect(isOwnedFeedItem({ type: 'event_group', id: 'e' })).toBe(false);
    expect(isOwnedFeedItem({ type: 'help_request_group', id: 'h' })).toBe(false);
    expect(isOwnedFeedItem({ type: 'post', id: 'p' })).toBe(true);
  });

  it('classifies nothing as followed while the read has not resolved', () => {
    const unknown = createFollowedTest(UNKNOWN_DISCOVERY_PROFILE, undefined);
    expect(unknown({ type: 'post', id: 'p', authorUserId: 'friend' })).toBe(false);
  });
});
