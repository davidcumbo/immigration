import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import { formatUnreadBadgeCount } from './UnreadBadge';

describe('formatUnreadBadgeCount', () => {
  it('formats positive counts and caps at 99+', () => {
    expect(formatUnreadBadgeCount(0)).toBe('');
    expect(formatUnreadBadgeCount(3)).toBe('3');
    expect(formatUnreadBadgeCount(99)).toBe('99');
    expect(formatUnreadBadgeCount(100)).toBe('99+');
  });
});

describe('UnreadBadge look', () => {
  it('uses the error red token and sits above the control', () => {
    const source = readSource('src/components/UnreadBadge.tsx');
    expect(source).toContain("background: 'var(--color-error)'");
    expect(source).toContain("color: '#ffffff'");
    expect(source).toContain('absolute -top-2 -right-1.5');
  });
});
