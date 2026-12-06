import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const page = readFileSync(path.join(process.cwd(), 'src/pages/AccommodationsPage.tsx'), 'utf8');

describe('accommodations directory matches platform chrome', () => {
  it('uses the header lupa search, filter dialog and empty state', () => {
    expect(page).toContain('search={{');
    expect(page).toContain('showSearch');
    expect(page).not.toContain('DirectorySearchBar');
    expect(page).toContain('FilterDialog');
    expect(page).toContain('UiEmptyState');
    expect(page).not.toContain('PageFilterBar');
  });

  it('keeps list and detail inside ui-page / ui-shell with platform pills', () => {
    expect(page).toContain('ui-page');
    expect(page).toContain('ui-shell');
    expect(page).toContain('ui-pill ui-pill--primary');
    expect(page).not.toContain('bg-black');
    expect(page).not.toContain('bg-cta');
  });

  it('puts the create control on the left beside Back (not on the right with search)', () => {
    expect(page).toContain('left={session ? (');
    expect(page).toContain('strokeWidth={4.5}');
    expect(page).not.toContain('right={session');
  });
});

