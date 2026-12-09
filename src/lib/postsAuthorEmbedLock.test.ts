import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * post_audio_listens (20261209013000) adds a posts↔profiles M2M via listener_id.
 * Bare `author:profiles(...)` then 300s with PGRST201 — Guardados /post/:id shows
 * "Publicação não encontrada". Every posts→author embed must name posts_author_id_fkey.
 */
describe('posts author embed after post_audio_listens', () => {
  const files = [
    'src/pages/PostPage.tsx',
    'src/pages/ProfilePage.tsx',
    'src/hooks/useHomeFeed.ts',
    'src/components/Feed.tsx',
    'src/lib/savedItems.ts',
  ];

  it('names posts_author_id_fkey on every posts→profiles author embed', () => {
    for (const file of files) {
      const src = readSource(file);
      expect(src, file).toContain('profiles!posts_author_id_fkey');
      expect(src, file).not.toMatch(/author:profiles\(/);
    }
  });
});
