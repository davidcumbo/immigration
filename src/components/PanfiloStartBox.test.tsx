// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('./ui/PlatformMotion', () => ({ usePlatformReducedMotion: () => true }));
vi.mock('./PanfiloAvatar', () => ({ PanfiloAvatar: () => <span data-testid="avatar" /> }));
vi.mock('motion/react', async () => {
  const { createElement, forwardRef } = await import('react');
  const plain = (tag: string) => forwardRef<HTMLElement, Record<string, unknown>>((props, ref) => {
    const { initial: _i, animate: _a, exit: _e, transition: _t, ...rest } = props;
    return createElement(tag, { ...rest, ref });
  });
  const cache = new Map<string, ReturnType<typeof plain>>();
  return {
    motion: new Proxy({}, { get: (_t, tag: string) => { if (!cache.has(tag)) cache.set(tag, plain(tag)); return cache.get(tag); } }),
    AnimatePresence: ({ children }: { children?: unknown }) => children ?? null,
  };
});

import { PanfiloStartBox } from './PanfiloStartBox';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const onLaunch = vi.fn();
function Landing() {
  const location = useLocation();
  return <p data-testid="landed">{JSON.stringify(location.state)}</p>;
}
beforeEach(() => {
  onLaunch.mockClear();
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  act(() => root.render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<PanfiloStartBox onLaunch={onLaunch} />} />
        <Route path="/my-journey" element={<Landing />} />
      </Routes>
    </MemoryRouter>,
  ));
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const type = (value: string) => act(() => {
  const field = host.querySelector('textarea')!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
});

describe('"Organizar o meu processo de viagem"', () => {
  it('is a button; the Panfilo.ai input opens in place on a tap', () => {
    expect(host.querySelector('textarea')).toBeNull();
    const button = host.querySelector('button')!;
    expect(button.textContent).toContain('feedOrganizeJourney');
    act(() => button.click());
    expect(host.querySelector('textarea')).not.toBeNull();
    expect(host.querySelector('[data-testid="avatar"]')).not.toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });

  it('sending takes the member to the Painel de Viagem with their words, and closes the menu', () => {
    act(() => (host.querySelector('button') as HTMLButtonElement).click());
    const send = host.querySelector('button.pf-start-send') as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    type('Quero emigrar com a minha família');
    expect(send.disabled).toBe(false);
    act(() => send.click());
    expect(onLaunch).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-testid="landed"]')?.textContent).toBe('{"panfiloStart":"Quero emigrar com a minha família"}');
  });

  it('Enter sends, Shift+Enter does not, and an empty box sends nothing', () => {
    act(() => (host.querySelector('button') as HTMLButtonElement).click());
    const key = (init: KeyboardEventInit) => act(() => { host.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })); });
    key({ key: 'Enter' });
    expect(onLaunch).not.toHaveBeenCalled();
    type('Olá');
    key({ key: 'Enter', shiftKey: true });
    expect(onLaunch).not.toHaveBeenCalled();
    key({ key: 'Enter' });
    expect(onLaunch).toHaveBeenCalledTimes(1);
  });
});

describe('the Home\'s create menu', () => {
  const feed = readSource('src/components/Feed.tsx');
  it('has "Postar story" and "Criar publicação" side by side above the bar, and Panfilo.ai\'s box under it', () => {
    const top = feed.indexOf('grid grid-cols-2 gap-2 p-2 pb-0');
    const bar = feed.indexOf('HOME_FEED_LAYOUT.modeBarRow');
    const box = feed.indexOf('<PanfiloStartBox');
    expect(top).toBeGreaterThan(-1);
    expect(feed.slice(top, bar)).toContain("t('postStoryBtn')");
    expect(feed.slice(top, bar)).toContain("t('createPost')");
    expect(box).toBeGreaterThan(bar);
  });
});
