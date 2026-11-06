// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * The stories page (/turismo, "Stories") opens a tapped story in the platform's one story viewer —
 * StoryLightbox, the same the Home stories open — at the story tapped, with the page's own stories
 * as the list it pages through. It has no viewer of its own any more.
 */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const story = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(n), user_id: `author-${n}`, media_url: `https://immitrip.com/media/stories/${n}.webp`, description: null,
  created_at: `2026-11-06T10:0${n}:00Z`, expires_at: '2099-01-01T00:00:00Z', reactions_count: 0, views_count: 0,
  full_name: `Pessoa ${n}`, avatar_url: null, media_type: 'image', ...over,
});
const PAGE = [story(1), story(2, { media_type: 'video' }), story(3)];

const db = vi.hoisted(() => ({ calls: [] as Array<{ fn: string; args: unknown }>, linked: null as unknown }));
vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: { getUser: () => Promise.resolve({ data: { user: null } }) },
    rpc: (fn: string, args: unknown) => {
      db.calls.push({ fn, args });
      if (fn === 'get_turismo_post_by_id') return { maybeSingle: () => Promise.resolve({ data: db.linked, error: null }) };
      return Promise.resolve({ data: fn === 'get_paginated_turismo_posts' ? PAGE : null, error: null });
    },
  },
}));

type ViewerProps = {
  stories: Array<{ id: string }>; activeId: string | null; originRect?: DOMRect | null;
  endPrompt?: boolean; onActiveIdChange: (id: string) => void; onClose: () => void;
};
const viewer = vi.hoisted(() => ({ props: null as null | ViewerProps }));
vi.mock('./StoryLightbox', () => ({
  StoryLightbox: (props: ViewerProps) => { viewer.props = props; return null; },
}));
vi.mock('./StoryComposer', () => ({ StoryComposer: () => null }));
vi.mock('../lib/reelsCache', () => ({ getReelsFromCache: () => null, saveReelsToCache: () => undefined }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));

import { TurismoStories } from './TurismoStories';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
class NoIntersections { observe() {} disconnect() {} }
Object.assign(globalThis, { IntersectionObserver: NoIntersections });

let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;

async function draw(url = '/turismo?tab=stories') {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <TurismoStories />
      </MemoryRouter>
    </QueryClientProvider>,
  ));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
}

const tiles = () => Array.from(host.querySelectorAll<HTMLDivElement>('.ui-card'));

beforeEach(() => {
  db.calls = [];
  db.linked = null;
  viewer.props = null;
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the stories page and the story viewer', () => {
  it('opens StoryLightbox at the tapped story, paging through the page\'s stories', async () => {
    await draw();
    expect(tiles()).toHaveLength(3);
    expect(viewer.props?.activeId).toBeNull();

    await act(async () => { tiles()[1].click(); });

    expect(viewer.props?.activeId).toBe(id(2));
    expect(viewer.props?.stories.map((s) => s.id)).toEqual([id(1), id(2), id(3)]);
    // Grows out of the tile tapped, and ends on the feed's own "post yours" page.
    expect(viewer.props?.originRect).toBeTruthy();
    expect(viewer.props?.endPrompt).toBe(true);

    // Turning the page inside the viewer moves the open story; closing it closes the viewer.
    await act(async () => viewer.props!.onActiveIdChange(id(3)));
    expect(viewer.props?.activeId).toBe(id(3));
    await act(async () => viewer.props!.onClose());
    expect(viewer.props?.activeId).toBeNull();
  });

  it('a ?post= link to a loaded story opens it, with no extra read', async () => {
    await draw(`/turismo?post=${id(3)}`);
    expect(viewer.props?.activeId).toBe(id(3));
    expect(db.calls.some((call) => call.fn === 'get_turismo_post_by_id')).toBe(false);
  });

  it('a ?post= link past the loaded pages reads that one story and puts it first', async () => {
    db.linked = story(9);
    await draw(`/turismo?post=${id(9)}`);
    expect(db.calls.filter((call) => call.fn === 'get_turismo_post_by_id')).toEqual([
      { fn: 'get_turismo_post_by_id', args: { p_post_id: id(9) } },
    ]);
    expect(viewer.props?.activeId).toBe(id(9));
    expect(viewer.props?.stories.map((s) => s.id)).toEqual([id(9), id(1), id(2), id(3)]);
  });

  it('has no story viewer of its own any more', () => {
    const source = readSource('src/components/TurismoStories.tsx');
    expect(source).toContain('<StoryLightbox');
    for (const gone of ['StoryVideo', 'StoryText', 'useStoryPlaybackTokens', "t('recommended')", "t('views')", 'increment_turismo_views', 'increment_turismo_reactions', 'flyingHearts']) {
      expect(source, gone).not.toContain(gone);
    }
  });
});
