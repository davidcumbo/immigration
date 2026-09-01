import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const source = fs.readFileSync(path.join(process.cwd(), 'src/pages/SearchPage.tsx'), 'utf8');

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
