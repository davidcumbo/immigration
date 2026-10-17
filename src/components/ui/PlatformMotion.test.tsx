// @vitest-environment jsdom
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installPageSpring, installViewportReveals } from '../../lib/viewportMotion';
import { PlatformMotionProvider, Reveal, RouteTransition } from './PlatformMotion';

let container: HTMLDivElement;
let reactRoot: Root | undefined;
let observerCallback: IntersectionObserverCallback;
let reduced: boolean;
const preferenceListeners = new Set<() => void>();
const observe = vi.fn();
const unobserve = vi.fn();
const disconnect = vi.fn();
const animations: { cancel: ReturnType<typeof vi.fn>; onfinish?: () => void; oncancel?: () => void }[] = [];
const animate = vi.fn(() => {
  const animation = { cancel: vi.fn(() => animation.oncancel?.()), onfinish: undefined as (() => void) | undefined, oncancel: undefined as (() => void) | undefined };
  animations.push(animation);
  return animation as unknown as Animation;
});
const originalAnimate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');

beforeEach(() => {
  vi.clearAllMocks();
  animations.length = 0;
  reduced = false;
  preferenceListeners.clear();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    get matches() { return reduced; },
    addEventListener: (_: string, listener: () => void) => preferenceListeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => preferenceListeners.delete(listener),
    addListener: () => {}, removeListener: () => {},
  })));
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) { observerCallback = callback; }
    observe = observe;
    unobserve = unobserve;
    disconnect = disconnect;
  });
  Object.defineProperty(Element.prototype, 'animate', { configurable: true, value: animate });
  container = document.createElement('div');
  container.id = 'root';
  document.body.append(container);
});

afterEach(() => {
  act(() => reactRoot?.unmount());
  reactRoot = undefined;
  container.remove();
  vi.unstubAllGlobals();
  if (originalAnimate) Object.defineProperty(Element.prototype, 'animate', originalAnimate);
  else delete (Element.prototype as Partial<Element>).animate;
});

function enter(card: Element) {
  observerCallback([{ target: card, isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
}

describe('viewport reveal lifecycle', () => {
  it('keeps opening cards visible while later cards retain the scroll reveal', async () => {
    reactRoot = createRoot(container);
    await act(async () => reactRoot!.render(<>
      <Reveal immediate style={{ transform: 'none' }}><article className="ui-card">Opening</article></Reveal>
      <Reveal style={{ transform: 'none' }}>Later</Reveal>
    </>));
    const stop = installViewportReveals(container);
    expect(observe).toHaveBeenCalledTimes(1);
    expect(observe).toHaveBeenCalledWith(container.children[1]);
    expect(container.children[0].textContent).toBe('Opening');
    expect(animate).not.toHaveBeenCalled();
    stop();
  });

  it('reveals plain sections, list rows and grid tiles without animating their containers twice', () => {
    container.innerHTML = '<section style="transform:none">Text content</section>'
      + '<section><div class="grid"><div style="transform:none">Tile</div><div style="transform:none">Tile</div></div></section>'
      + '<ul><li style="transform:none">Row</li></ul>'
      + '<nav><li style="transform:none">Navigation</li></nav>';
    const stop = installViewportReveals(container);
    expect(observe).toHaveBeenCalledTimes(4);
    expect(observe).toHaveBeenCalledWith(container.firstElementChild);
    expect(observe).not.toHaveBeenCalledWith(container.children[1]);
    stop();
  });

  it('does not move a form block being edited', () => {
    container.innerHTML = '<section style="transform:none"><input value="Draft"></section>';
    container.querySelector('input')!.focus();
    const stop = installViewportReveals(container);
    expect(observe).not.toHaveBeenCalled();
    expect((document.activeElement as HTMLInputElement).value).toBe('Draft');
    stop();
  });

  it('leaves content visible before observation and reveals it only once', () => {
    container.innerHTML = '<article class="ui-card" style="transform:none">Conteúdo</article>';
    const card = container.firstElementChild!;
    const stop = installViewportReveals(container);
    expect(card.getAttribute('style')).toBe('transform:none');
    expect(animate).not.toHaveBeenCalled();
    enter(card);
    enter(card);
    expect(animate).toHaveBeenCalledTimes(1);
    const frames = (animate.mock.calls as unknown as [Keyframe[], KeyframeAnimationOptions][])[0][0];
    expect(frames[0]).toMatchObject({ opacity: 0, translate: '0 22px', scale: 0.985 });
    expect(frames.at(-1)).toMatchObject({ opacity: 1, translate: '0 0px', scale: 1 });
    expect(unobserve).toHaveBeenCalledWith(card);
    stop();
    expect(animations[0].cancel).toHaveBeenCalled();
    expect(disconnect).toHaveBeenCalled();
  });

  it('keeps static shells, nested cards, fixed layers and managed motion out of the observer', () => {
    container.innerHTML = '<section data-static-shell="feed"><article class="ui-card" style="transform:none"></article></section>'
      + '<article class="ui-card" style="transform:none"><div class="ui-card" style="transform:none"></div></article>'
      + '<article class="ui-card" style="transform:none;position:sticky"></article>'
      + '<article class="ui-card" style="transform:none"><div class="fixed" role="dialog"></div></article>'
      + '<div data-motion-reveal="managed"><article class="ui-card" style="transform:none"></article></div>';
    const stop = installViewportReveals(container);
    expect(observe).toHaveBeenCalledTimes(1);
    expect(observe).toHaveBeenCalledWith(container.children[1]);
    stop();
  });

  it('cancels an active reveal immediately when its card opens a fixed dialog', async () => {
    container.innerHTML = '<article class="ui-card" style="transform:none"></article>';
    const card = container.firstElementChild!;
    const stop = installViewportReveals(container);
    enter(card);
    card.innerHTML = '<div class="fixed" role="dialog">Dialog</div>';
    await Promise.resolve();
    expect(animations[0].cancel).toHaveBeenCalledTimes(1);
    stop();
  });

  it('discovers appended cards in a frame and releases removed offscreen cards', async () => {
    let nextFrame: FrameRequestCallback | undefined;
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback) => { nextFrame = callback; return 1; }));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const stop = installViewportReveals(container);
    const card = document.createElement('article');
    card.className = 'ui-card';
    card.style.transform = 'none';
    container.append(card);
    await Promise.resolve();
    expect(observe).not.toHaveBeenCalled();
    nextFrame?.(0);
    expect(observe).toHaveBeenCalledWith(card);
    card.remove();
    await Promise.resolve();
    expect(unobserve).toHaveBeenCalledWith(card);
    stop();
  });

  it('keeps the content accessible when observation or native animation is unavailable', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    container.innerHTML = '<article class="ui-card">Conteúdo</article>';
    installViewportReveals(container)();
    expect(container.textContent).toBe('Conteúdo');
    expect(container.firstElementChild?.hasAttribute('hidden')).toBe(false);
    expect(animate).not.toHaveBeenCalled();
  });
});

describe('route and preference behavior', () => {
  it('springs content around CSS-fixed layers without moving their ancestors', () => {
    container.innerHTML = '<div><div style="position:fixed">Poster</div><main>Page</main></div>';
    const stop = installPageSpring(container);
    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate.mock.contexts[0]).toBe(container.querySelector('main'));
    stop();
  });

  it('leaves a page that opts out (data-motion="off", the Shorts canvas) exactly where it is', async () => {
    // The route spring slid the whole Shorts surface for most of a second after it opened,
    // and a tap in that window landed beside the control it was aimed at.
    container.innerHTML = '<div data-motion="off"><button>Voltar</button><section>Short</section></div>';
    const stop = installPageSpring(container);
    expect(animate).not.toHaveBeenCalled();
    container.firstElementChild!.append(document.createElement('article'));
    await Promise.resolve();
    expect(animate).not.toHaveBeenCalled();
    stop();
  });

  it('never fades in a Short card under data-motion="off", while other cards still reveal', () => {
    container.innerHTML = '<div role="feed" data-motion="off"><section style="transform:none">Short</section></div><article class="ui-card" style="transform:none">Post</article>';
    const stop = installViewportReveals(container);
    const short = container.querySelector('section')!;
    const post = container.querySelector('article')!;
    expect(observe).not.toHaveBeenCalledWith(short);
    expect(observe).toHaveBeenCalledWith(post);
    enter(post);
    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate.mock.contexts[0]).toBe(post);
    stop();
  });

  it('releases the page when an existing element becomes fixed during navigation', async () => {
    container.innerHTML = '<article><div>Panel</div></article>';
    const stop = installPageSpring(container);
    container.querySelector('article > div')!.setAttribute('style', 'position:fixed');
    await Promise.resolve();
    expect(animations[0].cancel).toHaveBeenCalled();
    stop();
  });

  it('cancels the previous spring during rapid navigation and settles on the current page', async () => {
    reactRoot = createRoot(container);
    await act(async () => reactRoot!.render(<RouteTransition transitionKey="/one"><p>One</p></RouteTransition>));
    await act(async () => reactRoot!.render(<RouteTransition transitionKey="/two"><p>Two</p></RouteTransition>));
    await act(async () => reactRoot!.render(<RouteTransition transitionKey="/three"><p>Three</p></RouteTransition>));
    expect(animations[0].cancel).toHaveBeenCalled();
    expect(animations[1].cancel).toHaveBeenCalled();
    expect(animations[2].cancel).not.toHaveBeenCalled();
    expect(container.textContent).toBe('Three');
  });

  it('keeps a lazy-page fallback static and fades the page when its content arrives', async () => {
    reactRoot = createRoot(container);
    await act(async () => reactRoot!.render(<RouteTransition transitionKey="/"><div data-static-shell="route" aria-busy="true">Carregando</div></RouteTransition>));
    expect(animate).not.toHaveBeenCalled();
    await act(async () => reactRoot!.render(<RouteTransition transitionKey="/"><article>Página</article></RouteTransition>));
    expect(animate).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe('Página');
  });

  it('preserves form state, DOM identity and focus when the transition key changes', async () => {
    let mounts = 0;
    function Form() { useEffect(() => { mounts += 1; }, []); return <input defaultValue="Rascunho" />; }
    reactRoot = createRoot(container);
    await act(async () => reactRoot!.render(<RouteTransition transitionKey="/one"><Form /></RouteTransition>));
    const input = container.querySelector('input')!;
    input.value = 'Texto em edição';
    input.focus();
    await act(async () => reactRoot!.render(<RouteTransition transitionKey="/two"><Form /></RouteTransition>));
    expect(mounts).toBe(1);
    expect(container.querySelector('input')).toBe(input);
    expect(input.value).toBe('Texto em edição');
    expect(document.activeElement).toBe(input);
    expect(animate).toHaveBeenCalledTimes(2);
  });

  it('stops in-flight effects when the device switches to reduced motion', async () => {
    reactRoot = createRoot(container);
    await act(async () => reactRoot!.render(<PlatformMotionProvider><RouteTransition transitionKey="/"><Reveal>Conteúdo</Reveal></RouteTransition></PlatformMotionProvider>));
    expect(animate).toHaveBeenCalledTimes(1);
    await act(async () => { reduced = true; preferenceListeners.forEach((listener) => listener()); });
    expect(animations[0].cancel).toHaveBeenCalled();
    expect(disconnect).toHaveBeenCalled();
    expect(container.textContent).toBe('Conteúdo');
    const calls = animate.mock.calls.length;
    await act(async () => reactRoot!.render(<PlatformMotionProvider><RouteTransition transitionKey="/next"><Reveal>Conteúdo</Reveal></RouteTransition></PlatformMotionProvider>));
    expect(animate).toHaveBeenCalledTimes(calls);
  });

  it('releases the route fade as soon as a dialog opens', async () => {
    reactRoot = createRoot(container);
    await act(async () => reactRoot!.render(<RouteTransition transitionKey="/"><p>Página</p></RouteTransition>));
    await act(async () => reactRoot!.render(<RouteTransition transitionKey="/"><p>Página</p><div className="fixed" role="dialog">Dialog</div></RouteTransition>));
    expect(animations[0].cancel).toHaveBeenCalled();
    expect(animate).toHaveBeenCalledTimes(1);
  });
});
