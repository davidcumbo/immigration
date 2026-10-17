import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * What a visit to a business (specialist) page reads, asserted on its source. Every read
 * removed here used to run on EVERY visit, by every visitor, and most grew with the platform
 * or with the visitor's own history rather than with the page.
 */
const PAGE = readSource('src/components/BusinessPage.tsx');

describe('a business page visit', () => {
  it('takes the viewer from the session, not from the Auth server', () => {
    expect(PAGE).toContain('const { session, user: viewer, profile: viewerProfile } = useAuth();');
    // The mount effect and the ownership check each made an auth.getUser() round trip.
    const ownership = PAGE.slice(PAGE.indexOf('const checkOwnership = '), PAGE.indexOf('const fetchActivationRequestStatus'));
    expect(ownership).not.toContain('getUser');
    expect(ownership).not.toContain(".from('profiles')");
    expect(PAGE).not.toContain('onAuthStateChange');
  });

  it('asks about the viewer\'s likes, reposts and saves on the posts listed only', () => {
    expect(PAGE).toContain('fetchFeedOverlay({ viewerId, postIds: ask, authorIds: [], rank: false, storyRank: false })');
    // The old reads: every saved post, every like and every repost the viewer ever made.
    expect(PAGE).not.toMatch(/from\('stamps'\)\s*\.select\('post_id'\)\s*\.eq\('author_id'/);
    expect(PAGE).not.toMatch(/from\('reposts'\)\s*\.select\('post_id'\)\s*\.eq\('author_id'/);
    expect(PAGE).not.toMatch(/from\('saved_items'\)\s*\.select\('post_id'\)/);
  });

  it('reads the business\'s posts a page at a time', () => {
    expect(PAGE).toContain('.range(from, from + BUSINESS_POSTS_PAGE_SIZE - 1);');
  });

  it('reads a post\'s moderation note from the record RLS shows only to its author or a moderator, and shows it only while pending or rejected', () => {
    expect(PAGE).toContain('.select(`*, ${POST_MODERATION_SELECT}, ${POST_SLIDES_SELECT}, ${POLL_SELECT}, ${POST_REFERENCE_SELECT}`)');
    expect(PAGE).toContain('moderation_note: pendingModerationNote(post),');
  });

  it('never blanks a grid it already has to refresh it', () => {
    expect(PAGE).toContain('{loadingPosts && posts.length === 0 ? (');
  });

  it('reads the community groups only when the owner opens the post composer', () => {
    expect(PAGE).toContain("if (!showCreatePost || allCommunityGroups.length > 0) return;");
  });
});
