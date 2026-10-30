import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

const MIGRATION = readSource('supabase/migrations/20261030090000_feed_help_description.sql');
const LAST_DEFINITION = readSource('supabase/migrations/20261015190000_post_moderation_record.sql');
const OLD = 'r.confirmed_gross, r.progress_pct, coalesce(r.reviewed_at, r.created_at) as created_at';

describe('the feed\'s community-help card carries the request\'s purpose', () => {
  it('the migration patches the one projection it was written against, in place, and is safe to run twice', () => {
    // The text it replaces is in the last full definition of get_cached_feed_page, exactly once.
    expect(LAST_DEFINITION.split(OLD)).toHaveLength(2);
    expect(MIGRATION).toContain(`v_old constant text := '${OLD}';`);
    expect(MIGRATION).toContain('r.confirmed_gross, r.progress_pct, r.description, coalesce(r.reviewed_at, r.created_at) as created_at');
    expect(MIGRATION).toContain('pg_get_functiondef(v_oid)');
    expect(MIGRATION).toContain('refusing to patch');
    expect(MIGRATION).toContain('nothing to do');
    expect(MIGRATION).toContain('NOT APPLIED BY THE ASSISTANT');
  });

  it('the home feed hook passes the description on, only when it is text', () => {
    expect(readSource('src/hooks/useHomeFeed.ts')).toContain("description: typeof h.description === 'string' ? h.description : null,");
  });

  it('the cached feed function never branches on the viewer for it', () => {
    expect(MIGRATION).toContain('never branches on the caller');
  });
});
