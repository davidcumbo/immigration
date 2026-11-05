import { describe, expect, it } from 'vitest';
import { isUuid } from './isUuid';

describe('isUuid', () => {
  it('accepts the canonical form in either case', () => {
    expect(isUuid('3f2b8c1e-9d4a-4b6e-8f10-2a5c7d9e1b34')).toBe(true);
    expect(isUuid('3F2B8C1E-9D4A-4B6E-8F10-2A5C7D9E1B34')).toBe(true);
  });

  it('refuses everything else, including a trailing newline that a lax pattern would let through', () => {
    for (const value of ['', 'abc', '3f2b8c1e-9d4a-4b6e-8f10-2a5c7d9e1b34x', ' 3f2b8c1e-9d4a-4b6e-8f10-2a5c7d9e1b34', '3f2b8c1e-9d4a-4b6e-8f10-2a5c7d9e1b34\n', 'cs_test_a1b2c3', null, undefined, 7, {}]) {
      expect(isUuid(value), String(value)).toBe(false);
    }
  });
});
