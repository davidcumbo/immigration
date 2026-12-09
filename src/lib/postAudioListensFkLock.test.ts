import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('post_audio_listens listener FK (definitive PGRST201 fix)', () => {
  it('points listener_id at auth.users so PostgREST keeps a single posts→profiles path', () => {
    const sql = readSource('supabase/migrations/20261209123000_post_audio_listens_auth_users_fk.sql');
    expect(sql).toContain('references auth.users(id)');
    expect(sql).toContain('notify pgrst');
    expect(sql).toContain('idx_post_audio_listens_listener');
    expect(sql).toContain('idx_post_audio_listens_post_listened');
  });

  it('keeps client author embeds on posts_author_id_fkey as defence in depth', () => {
    expect(readSource('src/pages/PostPage.tsx')).toContain('profiles!posts_author_id_fkey');
    expect(readSource('src/lib/savedItems.ts')).toContain('profiles!posts_author_id_fkey');
  });
});
