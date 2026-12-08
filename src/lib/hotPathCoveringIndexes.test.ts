import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Hot-path indexes for ~700k+ DAU — comments time order, poll/ad/path FK cascades.
 * Applied on production first; this migration keeps Git aligned.
 */
const MIGRATION = readFileSync(
  'supabase/migrations/20261208180000_hot_path_covering_indexes.sql',
  'utf8',
);

describe('hot-path covering indexes migration', () => {
  it('creates the audited covering indexes with IF NOT EXISTS', () => {
    expect(MIGRATION).toContain('comments_created_at_idx');
    expect(MIGRATION).toContain('comments_post_created_idx');
    expect(MIGRATION).toContain('poll_votes_option_id_idx');
    expect(MIGRATION).toContain('poll_votes_voter_id_idx');
    expect(MIGRATION).toContain('path_signal_events_country_id_idx');
    expect(MIGRATION).toContain('ad_delivery_events_campaign_id_idx');
    expect(MIGRATION).toContain('ad_delivery_events_ad_set_id_idx');
    expect(MIGRATION).toContain('ad_delivery_events_ad_account_id_idx');
    expect(MIGRATION).toMatch(/CREATE INDEX IF NOT EXISTS/g);
  });
});
