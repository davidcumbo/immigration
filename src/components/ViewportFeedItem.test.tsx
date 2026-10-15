// @vitest-environment jsdom
import { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ViewportFeedItem } from './ViewportFeedItem';

let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
let observers: { margin: string; callback: IntersectionObserverCallback }[];
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  observers = [];
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit) {
      observers.push({ margin: options.rootMargin!, callback });
    }
    observe() {} unobserve() {} disconnect() {}
  });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
function enter(index: number, near: boolean, visible = true) {
  act(() => observers.find(observer => observer.margin === (near ? '800px 0px' : '0px'))!.callback(
    [{ target: host.children[index], isIntersecting: visible } as IntersectionObserverEntry], {} as IntersectionObserver));
}
it('mounts two initial cards, reclaims distant cards and keeps their measured space', () => {
  const mounted = new Set<number>();
  function Card({ id }: { id: number }) {
    useEffect(() => { mounted.add(id); return () => { mounted.delete(id); }; }, [id]);
    return <article>Card {id}</article>;
  }
  act(() => root.render(<>{Array.from({ length: 100 }, (_, id) =>
    <ViewportFeedItem key={id} initial={id < 2}><Card id={id} /></ViewportFeedItem>)}</>));
  expect(mounted.size).toBe(2);
  expect(observers).toHaveLength(2);
  Object.defineProperty(host.children[0], 'offsetHeight', { value: 640 });
  enter(0, true, false);
  expect(mounted.has(0)).toBe(false);
  expect((host.children[0] as HTMLElement).style.minHeight).toBe('640px');
  enter(50, true);
  expect(mounted.has(50)).toBe(true);
  expect(mounted.size).toBe(2);
});
it('does not count placeholders as impressions and reports each rendered item once', () => {
  const seen = vi.fn();
  act(() => root.render(<ViewportFeedItem onVisible={seen}><article>Card</article></ViewportFeedItem>));
  enter(0, false);
  expect(seen).not.toHaveBeenCalled();
  enter(0, true);
  expect(seen).toHaveBeenCalledTimes(1);
  enter(0, false, false); enter(0, false);
  expect(seen).toHaveBeenCalledTimes(1);
});
it('delays retained slots until nearby and never remounts their exposure lifecycle', () => {
  const mounted = vi.fn();
  function Ad() { useEffect(mounted, []); return <article>Ad</article>; }
  act(() => root.render(<ViewportFeedItem retain><Ad /></ViewportFeedItem>));
  expect(mounted).not.toHaveBeenCalled();
  enter(0, true);
  enter(0, true, false);
  enter(0, true);
  expect(mounted).toHaveBeenCalledTimes(1);
  expect(host.textContent).toBe('Ad');
});
it('retains interacted cards, drafts and portals without mounting the rest of the feed', () => {
  act(() => root.render(<><ViewportFeedItem initial><button>Comment</button><textarea defaultValue="" /></ViewportFeedItem>
    <ViewportFeedItem><article>Far away</article></ViewportFeedItem></>));
  act(() => (host.querySelector('button') as HTMLButtonElement).click());
  host.querySelector('textarea')!.value = 'Draft';
  enter(0, true, false);
  expect(host.querySelector('textarea')!.value).toBe('Draft');
  const dialog = document.createElement('div'); dialog.setAttribute('role', 'dialog'); document.body.append(dialog);
  enter(1, true, false);
  expect(host.textContent).not.toContain('Far away');
  dialog.remove();
});
