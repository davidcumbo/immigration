import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Pins the database side of the required Paths fields (migration 20261006120000), which is
 * the actual control — the screen only mirrors it. Behaviour was rehearsed on the live
 * database in a rolled-back transaction; these assertions stop a later edit from quietly
 * removing a check.
 */
const SQL = fs.readFileSync(
  path.join(process.cwd(), 'supabase/migrations/20261006120000_paths_content_tags.sql'), 'utf8');

const fn = (name: string) => {
  const start = SQL.indexOf(`FUNCTION public.${name}(`);
  expect(start).toBeGreaterThan(-1);
  return SQL.slice(start, SQL.indexOf('\n$$;', start));
};

describe('required Paths fields — database rules', () => {
  it('shorts_publish requires both fields before writing anything', () => {
    const body = fn('shorts_publish');
    const check = body.indexOf('paths_clean_hashtags(p_hashtags, true)');
    expect(check).toBeGreaterThan(-1);
    expect(body).toContain('paths_clean_route_phrase(p_route_phrase, true)');
    expect(check).toBeLessThan(body.indexOf('UPDATE public.shorts'));
  });

  it('drops the old six-argument shorts_publish so no client can skip the fields', () => {
    expect(SQL).toContain('DROP FUNCTION IF EXISTS public.shorts_publish(uuid, text, text, uuid, text, text);');
  });

  it('enforces the fields on external video posts in a BEFORE trigger, and recomputes route countries', () => {
    expect(SQL).toMatch(/CREATE TRIGGER paths_enforce_post_tags_trg\s+BEFORE INSERT OR UPDATE ON public\.posts/);
    const body = fn('paths_enforce_post_tags');
    expect(body).toContain('paths_clean_hashtags(NEW.hashtags, v_video)');
    expect(body).toContain('NEW.route_destination_country_id := NULLIF');
  });

  it('never grants the new functions to anonymous callers', () => {
    for (const signature of [
      'paths_clean_hashtags(text[], boolean)', 'paths_clean_route_phrase(text, boolean)',
      'paths_parse_route(text)', 'shorts_publish(uuid, text, text, uuid, text, text, text[], text)',
    ]) {
      expect(SQL).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC, anon`);
    }
  });

  it('rejects links and markup in the phrase and bounds the tags', () => {
    expect(fn('paths_clean_route_phrase')).toContain("(https?://|www\\.)");
    expect(fn('paths_clean_hashtags')).toContain('cardinality(v_out) > 10');
  });
});
