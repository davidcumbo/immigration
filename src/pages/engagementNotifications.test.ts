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

  it('offers Acompanhar on companion and people-suggestion rows via the existing follow helper', () => {
    expect(PAGE).toContain("type === 'new_companion'");
    expect(PAGE).toContain("type === 'people_suggestion'");
    expect(PAGE).toContain('accompanyBack');
    expect(PAGE).toContain("from '../lib/recommendations/accompany'");
    expect(PAGE).toContain('followUser');
    expect(PAGE).not.toMatch(/supabase\.rpc\(\s*['"]follow_user['"]/);
  });
});

const SUGGESTION_MIGRATION = readSource('supabase/migrations/20261205080000_suggestion_notifications.sql');
const SUGGESTION_JOB = readSource('worker/jobs/suggestionNotify.ts');
const ACTIVITY_MIGRATION = readSource('supabase/migrations/20261206070000_notification_activity_tray.sql');

describe('suggestion notifications', () => {
  it('ticks people + community suggestions once per day via service-role RPC', () => {
    expect(SUGGESTION_MIGRATION).toContain('suggestion_notify_tick');
    expect(SUGGESTION_MIGRATION).toContain("'people_suggestion'");
    expect(SUGGESTION_MIGRATION).toContain("'community_suggestion'");
    expect(SUGGESTION_MIGRATION).toContain('suggestion');
    expect(SUGGESTION_JOB).toContain("SUGGESTION_NOTIFY");
    expect(SUGGESTION_JOB).toContain('suggestion_notify_tick');
  });

  it('maps suggestion types without a new browser write', () => {
    expect(PAGE).toContain("type === 'people_suggestion'");
    expect(PAGE).toContain("type === 'community_suggestion'");
    expect(PAGE).not.toMatch(/supabase\.from\(\s*['"]notifications['"]\)\.insert/);
  });
});

describe('activity tray notifications', () => {
  it('stores actor face + content preview and notifies short likes', () => {
    expect(ACTIVITY_MIGRATION).toContain('actor_avatar');
    expect(ACTIVITY_MIGRATION).toContain('preview_media');
    expect(ACTIVITY_MIGRATION).toContain("'short_like'");
    expect(ACTIVITY_MIGRATION).toContain('trg_short_likes_notify');
    expect(ACTIVITY_MIGRATION).toContain('display,avatarUrl');
  });

  it('groups Featured / Yesterday / Last 7 days and draws face + thumb', () => {
    expect(PAGE).toContain("'featured'");
    expect(PAGE).toContain("'yesterday'");
    expect(PAGE).toContain('<Avatar');
    expect(PAGE).toContain('preview_media');
    expect(PAGE).toContain('NOTIFICATION_COLUMNS_ACTIVITY');
  });
});
