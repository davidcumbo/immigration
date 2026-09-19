import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

const source = readSource('src/pages/SearchPage.tsx');

describe('SearchPage profile privacy', () => {
  it('does not request usernames from the public people search', () => {
    const profileSearch = source.match(/supabase\.from\('profiles'\)\.select\(([^\n]+)\.limit\(15\)/)?.[0] ?? '';
    expect(profileSearch).not.toContain('username');
    expect(profileSearch).not.toContain('email');
  });

  it('does not render a profile username in search cards', () => {
    expect(source).not.toContain('result.data?.username');
    expect(source).not.toContain('item.username');
  });
});
