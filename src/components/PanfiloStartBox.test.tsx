// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

const started = vi.hoisted(() => ({ value: false }));
const prefetchJourneyChat = vi.hoisted(() => vi.fn());
vi.mock('../lib/routePrefetch', () => ({ prefetchJourneyChat }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('./ui/PlatformMotion', () => ({ usePlatformReducedMotion: () => true }));
vi.mock('../hooks/usePanfiloConversationStarted', () => ({ usePanfiloConversationStarted: () => started.value }));
vi.mock('./ai/PanfiloChat', async () => {
  // The real composer, so what is checked is the chat's own input; only its avatar is stubbed.
  const real = await vi.importActual<typeof import('./ai/PanfiloChat')>('./ai/PanfiloChat');
  return real;
});
vi.mock('./PanfiloAvatar', () => ({ PanfiloAvatar: () => <span data-testid="avatar" /> }));
// The composer (src/panfiloChat) draws the same portrait through its own component.
vi.mock('../panfiloChat/PanfiloFace', () => ({ PanfiloFace: () => <span data-testid="avatar" /> }));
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

import { PanfiloStartBox, PanfiloStartInput } from './PanfiloStartBox';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const onLaunch = vi.fn();
function Landing() {
  const location = useLocation();
  return <p data-testid="landed">{JSON.stringify(location.state)}</p>;
}
function Harness() {
  const [open, setOpen] = useState(false);
  return <PanfiloStartBox open={open} onOpenChange={setOpen} onLaunch={onLaunch} />;
}
function mount() {
  act(() => root.render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<Harness />} />
        <Route path="/my-journey" element={<Landing />} />
      </Routes>
    </MemoryRouter>,
  ));
}
beforeEach(() => {
  started.value = false;
  onLaunch.mockClear();
  prefetchJourneyChat.mockClear();
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  mount();
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const type = (value: string) => act(() => {
  const field = host.querySelector('textarea')!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
});

describe('Panfilo.ai\'s entry in the create menu', () => {
  it('says "Organizar o meu processo de viagem", and "Continuar a organizar o processo" once a conversation has begun', () => {
    expect(host.querySelector('button')!.textContent).toContain('feedOrganizeJourney');
    act(() => root.unmount());
    root = createRoot(host);
    started.value = true;
    mount();
    expect(host.querySelector('button')!.textContent).toContain('feedContinueJourney');
  });

  it('opens the chat\'s own input in place on a tap, flush with the bar, and closes it on a second tap', () => {
    expect(host.querySelector('textarea')).toBeNull();
    const button = host.querySelector('button')!;
    act(() => button.click());
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelector('.pf-composer.pf-composer--flush textarea.pf-composer-field')).not.toBeNull();
    expect(host.querySelector('.pf-composer-wrap--flush')).not.toBeNull();
    // Panfilo.ai, avatar and name, first in the row — left of the microphone (a browser with dictation
    // draws it between this and send; jsdom has none).
    const row = Array.from(host.querySelector('.pf-composer-row')!.children).map((child) => child.className.split(' ')[0]);
    expect(row[0]).toBe('pf-identity');
    expect(host.querySelector('.pf-composer-row .pf-send')).not.toBeNull();
    expect(host.querySelector('.pf-identity [data-testid="avatar"]')).not.toBeNull();
    expect(host.querySelector('.pf-identity-name')?.textContent).toBe('Panfilo.ai');
    expect(document.activeElement).toBe(host.querySelector('textarea'));
    act(() => button.click());
    expect(host.querySelector('textarea')).toBeNull();
  });

  it('sending takes the member to the Painel de Viagem with their words, and closes the menu', () => {
    act(() => (host.querySelector('button') as HTMLButtonElement).click());
    const send = host.querySelector('button.pf-send') as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    type('Quero emigrar com a minha família');
    expect(send.disabled).toBe(false);
    act(() => send.click());
    expect(onLaunch).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-testid="landed"]')?.textContent).toBe('{"panfiloStart":"Quero emigrar com a minha família"}');
  });

  it('fetches the Painel de Viagem\'s code as soon as the member reaches for the box, so the hand-over finds it on the device', () => {
    const pill = host.querySelector('button') as HTMLButtonElement;
    expect(prefetchJourneyChat).not.toHaveBeenCalled();
    act(() => { pill.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
    expect(prefetchJourneyChat).toHaveBeenCalledTimes(1);
  });

  it('Panfilo.ai\'s avatar and name are one button that opens the chat, with nothing typed and nothing sent', () => {
    act(() => (host.querySelector('button') as HTMLButtonElement).click());
    const identity = host.querySelector('button.pf-identity') as HTMLButtonElement;
    expect(identity).not.toBeNull();
    expect(identity.type).toBe('button');
    expect(identity.querySelector('[data-testid="avatar"]')).not.toBeNull();
    expect(identity.textContent).toBe('Panfilo.ai');
    type('texto que não é enviado');
    act(() => identity.click());
    expect(onLaunch).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-testid="landed"]')?.textContent).toBe('{"panfiloOpen":true}');
  });

  it('Enter changes line and does not send; the button sends', () => {
    act(() => (host.querySelector('button') as HTMLButtonElement).click());
    const key = (init: KeyboardEventInit) => act(() => { host.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })); });
    key({ key: 'Enter' });
    expect(onLaunch).not.toHaveBeenCalled();
    type('Olá');
    key({ key: 'Enter', shiftKey: true });
    expect(onLaunch).not.toHaveBeenCalled();
    key({ key: 'Enter' });
    expect(onLaunch).not.toHaveBeenCalled();
    act(() => (host.querySelector('button.pf-send') as HTMLButtonElement).click());
    expect(onLaunch).toHaveBeenCalledTimes(1);
  });
});

describe('the Home\'s create menu', () => {
  const feed = readSource('src/components/Feed.tsx');
  it('has "Postar story" and "Criar publicação" side by side above the bar, and Panfilo.ai\'s entry under it', () => {
    const top = feed.indexOf('grid grid-cols-2 gap-2 p-2 pb-0');
    const bar = feed.indexOf('HOME_FEED_LAYOUT.modeBarRow');
    const box = feed.indexOf('<PanfiloStartBox');
    expect(top).toBeGreaterThan(-1);
    // The two come from the one list the platform menu's "+" draws as well (createActions.ts).
    expect(feed.slice(top, bar)).toContain("CREATE_ACTIONS.filter((a) => a.id !== 'journey')");
    expect(box).toBeGreaterThan(bar);
  });

  it('draws the "+" of the create button very thick, to draw the eye', () => {
    expect(feed).toContain('<Plus size={22} strokeWidth={4.5} aria-hidden="true" />');
  });

  it('folds the buttons above away while Panfilo.ai\'s input is open, and forgets that when the menu closes', () => {
    expect(feed).toContain('{isCreateMenuOpen && !isPanfiloInputOpen && (');
    expect(feed).toContain('useEffect(() => { if (!isCreateMenuOpen) setIsPanfiloInputOpen(false); }, [isCreateMenuOpen]);');
    expect(feed).toContain('<PanfiloStartBox open={isPanfiloInputOpen} onOpenChange={setIsPanfiloInputOpen}');
  });
});

// The platform menu's "+" draws this same input (ControlCenter, the owner, 2026-11-07: "o Panfilo do feed
// deve abrir aí mesmo no menu, com as mesmas funções"), and decides when the hand-over runs.
describe('the input the Feed\'s box and the platform menu share', () => {
  it('is what the Feed\'s box draws, and what the menu loads', () => {
    expect(readSource('src/components/PanfiloStartBox.tsx')).toContain('<PanfiloStartInput flush onLaunch={(go) => { onLaunch?.(); go(); }} />');
    expect(readSource('src/components/menu/ControlCenter.tsx')).toContain("import('../PanfiloStartBox').then((m) => ({ default: m.PanfiloStartInput }))");
  });

  it('hands the trip to the Painel de Viagem to its caller, who runs it when it chooses', () => {
    act(() => root.unmount());
    root = createRoot(host);
    let go: (() => void) | null = null;
    act(() => root.render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<PanfiloStartInput onLaunch={(next) => { go = next; }} />} />
          <Route path="/my-journey" element={<Landing />} />
        </Routes>
      </MemoryRouter>,
    ));
    expect(document.activeElement).toBe(host.querySelector('textarea'));
    type('Quero estudar no Canadá');
    act(() => (host.querySelector('button.pf-send') as HTMLButtonElement).click());
    // Not yet: the caller (the menu) closes first.
    expect(host.querySelector('[data-testid="landed"]')).toBeNull();
    act(() => go!());
    expect(host.querySelector('[data-testid="landed"]')?.textContent).toBe('{"panfiloStart":"Quero estudar no Canadá"}');
  });
});
