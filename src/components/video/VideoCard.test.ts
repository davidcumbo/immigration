// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VideoCard } from './VideoCard';
vi.mock('react-router-dom', () => ({
  Link: ({ to, state: _state, children, ...rest }: { to: string; state?: unknown; children?: React.ReactNode }) =>
    React.createElement('a', { href: to, ...rest }, children),
}));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../Avatar', () => ({ Avatar: () => null }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const CARD = {
  videoId: 'dQw4w9WgXcQ', title: 'Como pedir o visto', authorName: 'Ana Costa', authorPath: '/profile/ana',
  avatarUrl: '', createdAt: new Date().toISOString(),
};

let root: ReturnType<typeof createRoot> | undefined;
function render(props: React.ComponentProps<typeof VideoCard>) {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(React.createElement(VideoCard, props)));
  return host;
}
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ''; });

describe('VideoCard', () => {
  it('in a group, plays the video where the reader is: the still and the title open it, nothing leaves the page', () => {
    const onOpen = vi.fn();
    const host = render({ ...CARD, tap: { onOpen } });
    const openers = host.querySelectorAll('button');
    expect(openers).toHaveLength(2);
    expect(host.querySelector('a[href^="/post/"]')).toBeNull();
    act(() => openers[0].dispatchEvent(new MouseEvent('click', { bubbles: true })));
    act(() => openers[1].dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(onOpen).toHaveBeenCalledTimes(2);
    // The author still leads to the author.
    expect(host.querySelector('a[href="/profile/ana"]')).not.toBeNull();
  });

  it('in the Vídeos tab, opens the video\'s own page', () => {
    const host = render({ ...CARD, tap: { to: '/post/p1' } });
    expect(host.querySelectorAll('a[href="/post/p1"]')).toHaveLength(2);
    expect(host.querySelector('button')).toBeNull();
  });

  it('shows the video\'s still, never a player', () => {
    const host = render({ ...CARD, tap: { to: '/post/p1' } });
    expect(host.querySelector('iframe')).toBeNull();
    expect(host.querySelector('img')?.getAttribute('src')).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  });
});
