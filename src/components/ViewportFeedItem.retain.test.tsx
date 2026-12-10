// @vitest-environment jsdom
/**
 * PROOF A (runtime): retained slots stay mounted when the shared observer says "far".
 * Feed marks viral_shorts retain=true so the Shorts strip cannot unmount off-screen.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type NearListener = (visible: boolean) => void;
const nearListeners = new Map<Element, NearListener>();

vi.mock('./ViewportFeedItem', async () => {
  // Use the real module — we only stub IntersectionObserver below.
  return await vi.importActual('./ViewportFeedItem');
});

import { ViewportFeedItem } from './ViewportFeedItem';

let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;

beforeEach(() => {
  nearListeners.clear();
  vi.stubGlobal('IntersectionObserver', class {
    private readonly callback: IntersectionObserverCallback;
    private readonly margin: string;
    constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
      this.callback = callback;
      this.margin = String(options?.rootMargin ?? '');
    }
    observe(node: Element) {
      // observeNear uses '800px 0px'; observeVisible uses '0px'.
      if (this.margin.includes('800px')) {
        nearListeners.set(node, (visible) => {
          this.callback(
            [{ target: node, isIntersecting: visible, intersectionRatio: visible ? 1 : 0 } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          );
        });
      }
    }
    unobserve(node: Element) { nearListeners.delete(node); }
    disconnect() { nearListeners.clear(); }
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('ViewportFeedItem retain (PROOF A)', () => {
  it('unmounts children when far if retain=false', async () => {
    await act(async () => {
      root.render(
        <ViewportFeedItem initial retain={false}>
          <div data-testid="child">rail</div>
        </ViewportFeedItem>,
      );
    });
    expect(host.querySelector('[data-testid="child"]')).not.toBeNull();
    const slot = host.querySelector('[data-feed-slot]')!;
    const notify = nearListeners.get(slot);
    expect(notify).toBeTypeOf('function');
    act(() => notify!(false));
    expect(host.querySelector('[data-testid="child"]')).toBeNull();
  });

  it('keeps children mounted when far if retain=true (Shorts strip)', async () => {
    await act(async () => {
      root.render(
        <ViewportFeedItem initial retain>
          <div data-testid="shorts-rail">shorts</div>
        </ViewportFeedItem>,
      );
    });
    expect(host.querySelector('[data-testid="shorts-rail"]')).not.toBeNull();
    const slot = host.querySelector('[data-feed-slot]')!;
    const notify = nearListeners.get(slot);
    expect(notify).toBeTypeOf('function');
    act(() => notify!(false));
    expect(host.querySelector('[data-testid="shorts-rail"]')).not.toBeNull();
  });
});
