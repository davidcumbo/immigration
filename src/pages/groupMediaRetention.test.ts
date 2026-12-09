import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Group chat retention is enforced by infrastructure that does not live in this repo:
 * an R2 lifecycle rule on the `group-images/` prefix expires a photo 30 days after it is
 * posted, and the pg_cron job `delete-expired-topics` removes a topic once its
 * `expires_at` passes. Neither can be unit-tested here, and neither fails loudly if the
 * code drifts away from it — a photo written under a different prefix simply never
 * expires, exactly the way story media leaked before it was given a prefix of its own.
 *
 * So what is checked here is the join: that the code still writes where the rule looks,
 * and still asks for the lifetime the owner chose. See docs/story-media-lifecycle.md.
 */
const CHAT = readSource('src/pages/ChatGroupPage.tsx');
const WORKER = readSource('worker/index.ts');

describe('group chat media retention', () => {
  it('posts group photos under the prefix the 30-day R2 rule covers', () => {
    expect(CHAT).toContain("uploadToR2('group-images', selectedImage)");
    expect(CHAT).not.toContain("uploadToR2('message-images'");
  });

  it('keeps that prefix uploadable', () => {
    expect(WORKER).toContain('"group-images"');
  });

  it('gives a new topic a year, not the old month', () => {
    expect(CHAT).toContain('expiresAt.setFullYear(expiresAt.getFullYear() + 1)');
    expect(CHAT).not.toContain('expiresAt.setDate(expiresAt.getDate() + 30)');
  });

  it('survives the photo outliving its message, since it will', () => {
    // The row stays for as long as its topic; the object is gone at 30 days.
    // ChatLazyImage owns the broken-object fallback (manual download path).
    const lazy = readSource('src/components/chat/ChatLazyImage.tsx');
    expect(CHAT).toContain('ChatLazyImage');
    expect(lazy).toContain('setExpired(true)');
    expect(lazy).toContain("t('groupImageExpired')");
  });
});

