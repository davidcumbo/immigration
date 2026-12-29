// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedVideoPreview } from './FeedVideoPreview';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let notify: IntersectionObserverCallback | undefined;
class FakeObserver {
  constructor(callback: IntersectionObserverCallback) { notify = callback; }
  observe() {}
  disconnect() {}
  unobserve() {}
  takeRecords() { return []; }
  root = null;
  rootMargin = '';
  thresholds = [];
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', FakeObserver);
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('FeedVideoPreview', () => {
  it('starts a muted preview when the card is on screen and keeps the still', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(<FeedVideoPreview videoId="dQw4w9WgXcQ" title="Trip" />));
    expect(host.querySelector('img')).toBeTruthy();
    expect(host.querySelector('iframe')).toBeNull();
    act(() => notify?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    const frame = host.querySelector('iframe');
    expect(frame?.getAttribute('src')).toContain('mute=1');
    expect(frame?.getAttribute('src')).toContain('end=10');
    act(() => root.unmount());
  });
});
