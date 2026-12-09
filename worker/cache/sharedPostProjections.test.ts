import { describe, expect, it } from 'vitest';
import { latestMigrationDefinition } from '../../src/test/migrations';

/**
 * The SQL behind the Worker's shared post entries (20261015190000): no projection names a
 * staff-only field of a moderation decision, so the Worker's stripping (sharedPostRow.ts) is the
 * second line, not the only one.
 */
describe('the shared projections, as the newest migration defines them', () => {
  const FEED_PAGE = latestMigrationDefinition(/create or replace function public\.get_cached_feed_page\(/i, /\n\$function\$;/);
  const HYDRATE = latestMigrationDefinition(/create or replace function public\.feed_hydrate_posts\(/i, /\n\$function\$;/);
  const PROFILE_VIEW = latestMigrationDefinition(/create or replace function public\.get_cached_profile_view\(/i, /\n\$\$;/);

  it('none names a staff-only field or the moderation record', () => {
    for (const definition of [FEED_PAGE, HYDRATE, PROFILE_VIEW]) {
      expect(definition.length).toBeGreaterThan(500);
      for (const name of ['moderation_note', 'moderated_by', 'moderated_at', 'post_moderation']) {
        expect(definition).not.toContain(name);
      }
    }
  });

  it('the feed page and the cards still force approved posts, whoever warms the cache', () => {
    expect(FEED_PAGE).toContain("p.status = 'approved'");
    expect(HYDRATE).toContain("p.status = 'approved'");
  });

  it('the profile view shares a named list of columns, never the whole posts row', () => {
    expect(PROFILE_VIEW).not.toContain('select * from public.posts');
    expect(PROFILE_VIEW).not.toContain('join public.posts p');
    const list = PROFILE_VIEW.match(/post_rows as not materialized \(\s*select ([\s\S]*?)\s+from public\.posts\s*\)/);
    expect(list?.[1].split(',').map((column) => column.trim())).toEqual([
      'id', 'author_id', 'business_id', 'title', 'content', 'image_url', 'background_id', 'youtube_url', 'audio_url',
      'text_align', 'vertical_align', 'is_turismo', 'status', 'likes_count', 'comments_count', 'reposts_count',
      'audio_listens_count',
      'created_at', 'referenced_article_id', 'hashtags', 'route_phrase', 'route_origin_country_id',
      'route_destination_country_id',
    ]);
  });
});
