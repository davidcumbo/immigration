// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));

import { FeedToTopButton } from './FeedToTopButton';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const scrollTo = vi.fn();
function scrollTo_(y: number) {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
  act(() => { window.dispatchEvent(new Event('scroll')); });
}
beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  scrollTo.mockClear();
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  act(() => root.render(<FeedToTopButton />));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

describe('the arrow back to the top of the feed', () => {
  it('is not there at the top, nor just below it', () => {
    expect(host.querySelector('button')).toBeNull();
    scrollTo_(500);
    act(() => { vi.advanceTimersByTime(2000); });
    expect(host.querySelector('button')).toBeNull();
  });

  it('appears when the reader is far down and has stopped scrolling — not while they scroll', () => {
    scrollTo_(3000);
    act(() => { vi.advanceTimersByTime(300); });
    expect(host.querySelector('button')).toBeNull();
    scrollTo_(3100);
    act(() => { vi.advanceTimersByTime(300); });
    expect(host.querySelector('button')).toBeNull();
    act(() => { vi.advanceTimersByTime(800); });
    expect(host.querySelector('button.feed-to-top')).not.toBeNull();
    // Scrolling again puts it away.
    scrollTo_(3300);
    expect(host.querySelector('button')).toBeNull();
  });

  it('a tap takes the reader straight to the top and puts the arrow away', () => {
    scrollTo_(5000);
    act(() => { vi.advanceTimersByTime(1000); });
    act(() => { (host.querySelector('button') as HTMLButtonElement).click(); });
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
    expect(host.querySelector('button')).toBeNull();
  });

  it('sits in the bottom-right corner as glass like the footer pill, above the bottom navigation', () => {
    const css = readSource('src/components/ui/surface.css');
    const src = readSource('src/components/FeedToTopButton.tsx');
    const block = css.slice(css.indexOf('.feed-to-top {'), css.indexOf('}', css.indexOf('.feed-to-top {')));
    expect(block).toContain('position: fixed;');
    expect(block).toContain('right: 16px;');
    expect(block).toContain('bottom: calc(88px + env(safe-area-inset-bottom));');
    expect(block).toContain('width: 44px;');
    expect(block).toContain('height: 44px;');
    expect(block).toContain('color: var(--color-foreground);');
    expect(block).not.toContain('background: var(--color-accent);');
    expect(src).toContain('feed-to-top ui-glass-float ui-glass-float--liquid');
  });
});
