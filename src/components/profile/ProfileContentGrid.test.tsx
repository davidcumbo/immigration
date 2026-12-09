// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../../test/readSource';

const CANVAS = { id: 'europe-torre-eiffel-noturna', thumb: { webp: 'canvas/img/eiffel/thumb.webp', avif: 'canvas/img/eiffel/thumb.avif' } };
vi.mock('../../hooks/useCanvasCatalog', () => ({
  useCanvasEntry: (id: string | null) => ({ data: id === CANVAS.id ? CANVAS : id ? null : undefined }),
}));
vi.mock('../../lib/canvas/catalog', () => ({ resolveCanvasUrl: (entry: typeof CANVAS) => `/${entry.thumb.webp}` }));
vi.mock('../../lib/shortsClient', () => ({ shortMediaUrl: (id: string, path: string | null) => (path ? `/media/${id}/${path}` : '') }));

import { ProfileContentGrid, ProfilePostTile, ProfileShortGridTile } from './ProfileContentGrid';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const render = (node: React.ReactNode) => act(() => root.render(<MemoryRouter>{node}</MemoryRouter>));

describe('the profile grid draws contents as the Guardados grid does', () => {
  it('a photo post is its photo; a Canvas text post is the photo with its words over it; a plain text post is its words', () => {
    const onOpen = vi.fn();
    render(
      <ProfileContentGrid>
        <ProfilePostTile post={{ id: 'p1', image: '/photo.webp', content: 'Lisboa' }} fallbackLabel="Publicação" />
        <ProfilePostTile post={{ id: 'p2', content: '<p>Tipos de <b>migração</b></p>', backgroundId: CANVAS.id }} fallbackLabel="Publicação" />
        <ProfilePostTile post={{ id: 'p3', title: 'kkkk LIFE GOES ON' }} fallbackLabel="Publicação" />
        <ProfilePostTile post={{ id: 'p4', image: '/v.webp', youtube_url: 'https://youtu.be/x' }} fallbackLabel="Publicação" />
        <ProfilePostTile post={{ id: 'p5', audio_url: '/media/audios/u/n.webm' }} fallbackLabel="Publicação" />
        <ProfileShortGridTile item={{ id: 's1', caption: 'Bom dia', poster_path: 'poster.jpg', video_path: 'v.mp4', duration_seconds: 20, views_count: 1, likes_count: 0 }} token={undefined} label="Short" onOpen={onOpen} />
      </ProfileContentGrid>,
    );
    const grid = host.querySelector('.saved-grid.saved-grid--profile')!;
    // In the cart's frame: the same card draws the hairline and the corners (the owner, 2026-10-30).
    expect(grid.classList.contains('ui-card')).toBe(true);
    const tiles = Array.from(grid.children) as HTMLElement[];
    expect(tiles).toHaveLength(6);
    expect(tiles.every((tile) => tile.classList.contains('saved-tile'))).toBe(true);

    expect(tiles[0].getAttribute('href')).toBe('/post/p1');
    expect(tiles[0].querySelector('img')?.getAttribute('src')).toBe('/photo.webp');
    expect(tiles[0].querySelector('.saved-tile-text')).toBeNull();

    expect(tiles[1].classList.contains('saved-tile--over-photo')).toBe(true);
    expect(tiles[1].querySelector('img')?.getAttribute('src')).toBe('/canvas/img/eiffel/thumb.webp');
    expect(tiles[1].querySelector('.saved-tile-title')?.textContent).toBe('Tipos de migração');

    expect(tiles[2].querySelector('img')).toBeNull();
    expect(tiles[2].querySelector('.saved-tile-title')?.textContent).toBe('kkkk LIFE GOES ON');

    expect(tiles[3].querySelector('.saved-tile-badge')).not.toBeNull();
    expect(tiles[0].querySelector('.saved-tile-badge')).toBeNull();

    // Voice post: microphone mark centred on the preview (not the corner video badge).
    expect(tiles[4].querySelector('.saved-tile-mark')).not.toBeNull();
    expect(tiles[4].querySelector('.saved-tile-badge')).toBeNull();
    expect(tiles[4].querySelector('.saved-tile-title')?.textContent).toBe('Publicação');

    expect(tiles[5].querySelector('img')?.getAttribute('src')).toBe('/media/s1/poster.jpg');
    expect(tiles[5].querySelector('.saved-tile-badge')).not.toBeNull();
    expect(tiles[5].getAttribute('aria-label')).toBe('Short: Bom dia');
    act(() => tiles[5].click());
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('locks the centre mic mark for audio tiles in CSS and the tile source', () => {
    const grid = readSource('src/components/profile/ProfileContentGrid.tsx');
    const css = readSource('src/components/saved/saved.css');
    expect(grid).toContain('audio_url');
    expect(grid).toContain('saved-tile-mark');
    expect(grid).toContain('<Mic');
    expect(css).toContain('.saved-tile-mark');
    expect(css).toContain('transform: translate(-50%, -50%)');
  });
});

describe('the profile page uses that grid for its posts, Shorts and reposts', () => {
  const page = readSource('src/pages/ProfilePage.tsx');
  it('mixes a specialist\'s Shorts with the posts, newest first, through the Shorts tab\'s own query', () => {
    expect(page).toContain("queryKey: ['business-shorts-live', specialist?.id ?? '']");
    expect(page).toContain('fetchPageShorts(specialist!.id, 30, null)');
    expect(page).toMatch(/pageShorts\.map\(\(short\) => \(\{ kind: 'short' as const/);
    expect(page.match(/<ProfileContentGrid>/g)).toHaveLength(2);
    expect(page).not.toContain('PROFILE_GRID_CLASS');
  });

  it('keeps three columns on a computer, where the Guardados page goes to four', () => {
    expect(readSource('src/components/saved/saved.css')).toContain('.saved-grid.saved-grid--profile { grid-template-columns: repeat(3, minmax(0, 1fr)); }');
  });
});
