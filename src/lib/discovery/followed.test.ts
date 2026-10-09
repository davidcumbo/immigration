import { describe, expect, it } from 'vitest';
import { createFollowedTest, isOwnedFeedItem } from './followed';
import { UNKNOWN_DISCOVERY_PROFILE, type DiscoveryProfile } from './types';

const profile: DiscoveryProfile = {
  ...UNKNOWN_DISCOVERY_PROFILE,
  followedUserIds: ['friend'],
  followedBusinessIds: ['page'],
  communityIds: ['group'],
  resolved: true,
};

describe('followed classification', () => {
  const isFollowed = createFollowedTest(profile, 'me');

  it('counts posts from accompanied accounts, followed pages and the reader themself', () => {
    expect(isFollowed({ type: 'post', id: 'p1', authorUserId: 'friend' })).toBe(true);
    expect(isFollowed({ type: 'post', id: 'p2', authorUserId: 'me' })).toBe(true);
    expect(isFollowed({
      type: 'post', id: 'p3', authorUserId: 'staff', author: { id: 'page', isBusiness: true },
    })).toBe(true);
    expect(isFollowed({ type: 'post', id: 'p4', authorUserId: 'stranger' })).toBe(false);
  });

  it('does not count a business post just because the page id looks like a followed person', () => {
    // `author.id` is the PAGE for a business post, so it is only ever matched against the
    // pages this reader follows — never against their people.
    const test = createFollowedTest({ ...profile, followedBusinessIds: [] }, 'me');
    expect(test({ type: 'post', id: 'p', authorUserId: 'stranger', author: { id: 'friend', isBusiness: true } })).toBe(false);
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
