import { describe, expect, it } from 'vitest';
import { formatUnreadBadgeCount } from './UnreadBadge';

describe('formatUnreadBadgeCount', () => {
  it('formats positive counts and caps at 99+', () => {
    expect(formatUnreadBadgeCount(0)).toBe('');
    expect(formatUnreadBadgeCount(3)).toBe('3');
    expect(formatUnreadBadgeCount(99)).toBe('99');
    expect(formatUnreadBadgeCount(100)).toBe('99+');
  });
});
