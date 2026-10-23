// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { YouTubeVideoGrid, type YouTubeVideoPost } from './YouTubeVideoGrid';
vi.mock('react-router-dom', () => ({
  Link: ({ to, state: _state, children, ...rest }: { to: string; state?: unknown; children?: React.ReactNode }) =>
    React.createElement('a', { href: to, ...rest }, children),
}));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../Avatar', () => ({ Avatar: () => null }));

function video(id: string, youtubeUrl: string, title: string | null): YouTubeVideoPost {
  return {
    id, title, youtube_url: youtubeUrl, created_at: new Date().toISOString(), author_id: 'author',
    author: { full_name: 'Ana Costa', avatar_url: null },
  };
}

function render(videos: YouTubeVideoPost[]) {
  const markup = renderToStaticMarkup(React.createElement(YouTubeVideoGrid, {
    videos, loading: false, errorMessage: 'erro', emptyMessage: 'vazio', anonymousLabel: 'Anónimo', videoLabel: 'Vídeo',
  }));
  return new DOMParser().parseFromString(markup, 'text/html');
}

describe('the Vídeos tab', () => {
  it('lists each video as YouTube\'s still and a link to its own page — never a player', () => {
    const doc = render([
      video('a', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Como pedir o visto'),
      video('b', 'https://youtu.be/abcdefghij1', null),
    ]);
    expect(doc.querySelector('iframe')).toBeNull();
    expect(doc.querySelectorAll('article')).toHaveLength(2);
    expect(doc.querySelector('img[src="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"]')).not.toBeNull();
    expect(doc.querySelector('a[href="/post/a"]')?.getAttribute('aria-label')).toBe('Como pedir o visto');
    // A post published with a link and no title still reads as something.
    expect(doc.querySelector('a[href="/post/b"]')?.getAttribute('aria-label')).toBe('Vídeo');
  });

  it('signs every video with the person who posted it, linked to their profile', () => {
    const doc = render([video('a', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'T')]);
    const byline = [...doc.querySelectorAll('a[href="/profile/author"]')];
    expect(byline.length).toBeGreaterThan(0);
    expect(byline.some((link) => link.textContent === 'Ana Costa')).toBe(true);
    expect(doc.querySelector('a[href^="/specialists/"]')).toBeNull();
  });

  it('two columns on every screen, the phone included', () => {
    const grid = render([video('a', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'T')]).querySelector('.grid')!;
    expect(grid.classList.contains('grid-cols-2')).toBe(true);
    expect([...grid.classList].some((name) => /^(?:sm|md|lg):grid-cols-/.test(name))).toBe(false);
  });

  it('drops a row whose stored link holds no video id', () => {
    const doc = render([video('x', 'https://example.com/not-a-video', 'Nada')]);
    expect(doc.querySelectorAll('article')).toHaveLength(0);
  });
});
