import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Site header (Navigation.tsx Navbar) must not carry a desktop search field —
 * search lives in Feed's mode bar and page lupas (owner, 2026-12-06).
 */
const NAV = readSource('src/components/Navigation.tsx');

describe('site header has no desktop search field', () => {
  it('does not mount the centred header search input', () => {
    expect(NAV).not.toContain('searchPlaceholder');
    expect(NAV).not.toContain('max-w-[420px]');
    expect(NAV).not.toContain('handleSearch');
    expect(NAV).not.toContain('setSearchQuery');
    expect(NAV).not.toMatch(/Pesquisar no HIMMIH TRIP/);
  });
});
