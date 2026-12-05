import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Engagement notices (post like, post comment, new group topic) and the
 * Acompanhar-de-volta control on companion rows.
 */
const MIGRATION = readSource('supabase/migrations/20261205070000_engagement_notifications.sql');
const PAGE = readSource('src/pages/NotificationsPage.tsx');

describe('engagement notifications', () => {
  it('writes post_like from stamps, post_comment from comments, group_topic_created from topics', () => {
    expect(MIGRATION).toContain("'post_like'");
    expect(MIGRATION).toContain('trg_stamps_notify_post_like');
    expect(MIGRATION).toContain("'post_comment'");
    expect(MIGRATION).toContain('trg_comments_notify_post_comment');
    expect(MIGRATION).toContain("'group_topic_created'");
    expect(MIGRATION).toContain('trg_group_topics_notify_created');
    expect(MIGRATION).toContain('like|stamp');
  });

  it('keeps mentions separate and never lets a notice block the write', () => {
    expect(MIGRATION).not.toContain('register_comment_mentions');
    expect(MIGRATION).toContain('raise warning');
    expect(MIGRATION).toContain('on conflict (dedupe_key) do nothing');
  });

  it('offers Acompanhar de volta on new_companion rows via the existing follow helper', () => {
    expect(PAGE).toContain("type === 'new_companion'");
    expect(PAGE).toContain('accompanyBack');
    expect(PAGE).toContain("from '../lib/recommendations/accompany'");
    expect(PAGE).toContain('followUser');
    expect(PAGE).not.toMatch(/supabase\.rpc\(\s*['"]follow_user['"]/);
  });
});

const SUGGESTION_MIGRATION = readSource('supabase/migrations/20261205080000_suggestion_notifications.sql');
const SUGGESTION_JOB = readSource('worker/jobs/suggestionNotify.ts');

describe('suggestion notifications', () => {
  it('ticks people + community suggestions once per day via service-role RPC', () => {
    expect(SUGGESTION_MIGRATION).toContain('suggestion_notify_tick');
    expect(SUGGESTION_MIGRATION).toContain("'people_suggestion'");
    expect(SUGGESTION_MIGRATION).toContain("'community_suggestion'");
    expect(SUGGESTION_MIGRATION).toContain('suggestion');
    expect(SUGGESTION_JOB).toContain("SUGGESTION_NOTIFY");
    expect(SUGGESTION_JOB).toContain('suggestion_notify_tick');
  });

  it('maps suggestion types to tray icons without a new browser write', () => {
    expect(PAGE).toContain("type === 'people_suggestion'");
    expect(PAGE).toContain("type === 'community_suggestion'");
    expect(PAGE).not.toMatch(/supabase\.from\(\s*['"]notifications['"]\)\.insert/);
  });
});
