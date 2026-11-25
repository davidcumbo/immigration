import { describe, expect, it } from 'vitest';
import {
  buildSocialToggleMessage,
  isSocialToggleKind,
  isSocialToggleMessageV1,
  rpcKind,
} from './socialToggle';

const USER = 'a1000000-0000-4000-8000-000000000001';
const POST = 'a1000000-0000-4000-8000-000000000002';

describe('socialToggle message contract (himmih-social-toggles)', () => {
  it('builds a v1 social.toggle message the consumer accepts', () => {
    const msg = buildSocialToggleMessage({
      userId: USER,
      toggle: 'stamp',
      entityId: POST,
      desired: true,
      newId: () => 'a1000000-0000-4000-8000-000000000099',
      now: () => new Date('2026-11-12T00:00:00.000Z'),
    });
    expect(isSocialToggleMessageV1(msg)).toBe(true);
    expect(msg.kind).toBe('social.toggle');
    expect(rpcKind('shortLike')).toBe('shortlike');
  });

  it('accepts pipeline kinds and rejects shortRepost (sync fallback)', () => {
    expect(isSocialToggleKind('stamp')).toBe(true);
    expect(isSocialToggleKind('commentDislike')).toBe(true);
    expect(isSocialToggleKind('journeyCommentDislike')).toBe(true);
    expect(isSocialToggleKind('shortRepost')).toBe(false);
  });
});
