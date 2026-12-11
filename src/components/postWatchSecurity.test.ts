// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PostCard } from './PostCard';
const preload = vi.hoisted(() => vi.fn());
vi.mock('react-dom', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-dom')>()), createPortal: (children: React.ReactNode) => children, preload }));
vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
  useLocation: () => ({ pathname: '/', search: '', hash: '', state: null, key: 'test' }),
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
}));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'en' }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: vi.fn() }) }));
vi.mock('../lib/BookingContext', () => ({ useBooking: () => ({ openBooking: vi.fn() }) }));
vi.mock('../lib/supabase', () => ({ supabase: {} }));
vi.mock('../lib/feedInteractionMutations', () => {
  const toggle = () => ({ mutate: vi.fn(), isPending: false });
  return { useToggleStamp: toggle, useToggleRepost: toggle, useToggleSave: toggle };
});
vi.mock('../hooks/useCanvasCatalog', () => ({ useCanvasEntry: () => ({ data: null }) }));
vi.mock('./Avatar', () => ({ Avatar: () => null }));
vi.mock('./CommentSection', () => ({ CommentSection: () => null }));
vi.mock('./ShareMenu', () => ({ ShareMenu: () => null }));

const VIDEO_ID = 'dQw4w9WgXcQ';

function videoPost(content: string): any {
  return {
    id: 'post', timestamp: new Date().toISOString(), title: 'A video',
    author: { id: 'author', name: 'Author', handle: '@author', avatar: null },
    youtube_url: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
    content, likes: 0, comments: 0, reposts: 0,
  };
}

function renderCard(post: any, options: { priority?: boolean; variant?: 'feed' | 'watch' } = {}): string {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(React.createElement(
    QueryClientProvider,
    { client },
    React.createElement(PostCard, { post, session: null, ...options }),
  ));
}

describe('a video page\'s description (PostCard variant="watch")', () => {
  it('keeps rich text while removing executable HTML and unsafe links', () => {
    const post = videoPost('<p><strong>Safe description</strong></p><img src=x onerror=alert(1)><script>alert(1)</script><a href="javascript:alert(1)">link</a>');
    const markup = renderCard(post, { variant: 'watch' });
    const doc = new DOMParser().parseFromString(markup, 'text/html');
    const description = doc.querySelector('[data-testid="video-description"]')!;
    expect(description.querySelector('strong')?.textContent).toBe('Safe description');
    expect(description.querySelector('script, img, [onerror]')).toBeNull();
    expect(description.innerHTML).not.toContain('javascript:');
  });

  it('leaves the video to the page above it — no second thumbnail, no player, no frame', () => {
    const markup = renderCard(videoPost('<p>About</p>'), { variant: 'watch' });
    const doc = new DOMParser().parseFromString(markup, 'text/html');
    expect(doc.querySelector('iframe')).toBeNull();
    expect(doc.querySelector(`img[src*="${VIDEO_ID}"]`)).toBeNull();
  });

  it('preloads the same safe video still rendered by a priority feed card', () => {
    preload.mockClear();
    const markup = renderCard(videoPost('<p>About</p>'), { priority: true });
    const doc = new DOMParser().parseFromString(markup, 'text/html');
    const cover = doc.querySelector<HTMLImageElement>('img[src="https://i.ytimg.com/vi/' + VIDEO_ID + '/hqdefault.jpg"]');
    expect(cover).not.toBeNull();
    expect(cover?.getAttribute('fetchpriority')).toBe('high');
    expect(cover?.getAttribute('loading')).toBe('eager');
    expect(preload).toHaveBeenCalledWith(cover?.src, {
      as: 'image', fetchPriority: 'high', referrerPolicy: 'no-referrer',
    });
    expect(doc.querySelector('iframe')).toBeNull();
  });

  it('in the feed shows the video\'s still, never a live player', () => {
    const markup = renderCard(videoPost('<p>About</p>'));
    const doc = new DOMParser().parseFromString(markup, 'text/html');
    expect(doc.querySelector('iframe')).toBeNull();
    expect(doc.querySelector(`img[src="https://i.ytimg.com/vi/${VIDEO_ID}/hqdefault.jpg"]`)).not.toBeNull();
  });
});
