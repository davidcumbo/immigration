// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../../test/readSource';
import type { ShortFeedItem } from '../../lib/shortsClient';

vi.mock('../../lib/shortsClient', () => ({ shortMediaUrl: (id: string, path: string | null) => (path ? `/media/${id}/${path}` : null) }));

import { ShortsGrid } from './ShortsGrid';
import { PostGridSkeleton } from '../ui/Skeleton';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const short = (id: string) => ({ id, caption: `Short ${id}`, poster_path: 'poster.webp', views_count: 12 }) as unknown as ShortFeedItem;

/**
 * The owner, 2026-10-30: the Shorts grouping of Search and of the profile "devem adotar exatamente o
 * mesmo contorno e cantos" as the cart's items (Guardados). The cart's frame is `.ui-card` round the
 * grid (SavedCollectionPage); every grid of contents wears that one primitive — the hairline and the
 * rounded corners come from it, it clips the tiles, and its surface shows in the gaps.
 */
describe('every grid of contents wears the cart\'s frame', () => {
  it('the cart is the reference: its grid sits in a bare .ui-card', () => {
    const cart = readSource('src/pages/SavedCollectionPage.tsx');
    expect(cart).toMatch(/<section className="ui-card">\s*<SavedItemsGrid/);
    expect(readSource('src/components/saved/saved.css')).toContain('.ui-card > .saved-grid { border-radius: 0; }');
  });

  it('the Shorts grid (Search, /videos) is a .ui-card, with no black field of its own in the gaps', () => {
    act(() => root.render(<ShortsGrid items={[short('a'), short('b'), short('c')]} tokens={{}} loading={false} emptyMessage="vazio" onSelect={() => undefined} />));
    const grid = host.firstElementChild as HTMLElement;
    expect(grid.classList.contains('ui-card')).toBe(true);
    expect(grid.classList.contains('ui-card--flush')).toBe(true);
    expect(grid.classList.contains('grid-cols-3')).toBe(true);
    expect(grid.className).not.toContain('bg-background');
    expect(grid.querySelectorAll('button')).toHaveLength(3);
  });

  it('the profile\'s loading grid is framed like the grid that replaces it', () => {
    act(() => root.render(<PostGridSkeleton />));
    const grid = host.firstElementChild as HTMLElement;
    expect(grid.classList.contains('ui-card')).toBe(true);
    expect(grid.className).not.toContain('bg-background');
    expect(grid.children).toHaveLength(9);
  });

  it('the profile\'s posts, Shorts and reposts grid is the same card', () => {
    expect(readSource('src/components/profile/ProfileContentGrid.tsx')).toContain('className="ui-card ui-card--flush saved-grid saved-grid--profile"');
  });

  it('the profile\'s Shorts tab frames its loading grid and its grid, and no longer rules a line above them', () => {
    const tab = readSource('src/components/shorts/BusinessShortsTab.tsx');
    expect(tab.match(/ui-card ui-card--flush grid grid-cols-3 gap-\[2px\] sm:gap-1/g)).toHaveLength(2);
    expect(tab).not.toContain('bg-background sm:gap-1');
    // Two hairlines (the row's and the card's) would sit one on the other.
    expect(tab).not.toContain('border-b border-border px-3 py-3 sm:px-0');
  });

  it('Search frames its Explore grid at the page\'s own gutter (no negative margin) and its results grid in the same card', () => {
    const search = readSource('src/pages/SearchPage.tsx');
    // The container already keeps the cart's gutter (4px on a phone, 16px from 640px): a negative margin
    // would push the card out past the screen, as `-mx-4` and `-mx-3` both did.
    expect(search).not.toMatch(/-mx-[0-9]/);
    expect(search).toContain('className="ui-card ui-card--flush grid grid-cols-2 gap-[2px] sm:grid-cols-3"');
    expect(search).not.toContain('gap-[2px] bg-background');
  });
});
