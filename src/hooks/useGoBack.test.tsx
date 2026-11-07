// @vitest-environment jsdom
import React, { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { PageHeader } from '../components/ui/PageHeader';
import { useBackDismiss, useGoBack, useScreenBack, type BackDismiss } from './useGoBack';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let seen = { path: '', type: '' };
function Page({ fallback, replace }: { fallback: string; replace?: boolean }) {
  const goBack = useGoBack(fallback, { replace });
  const location = useLocation();
  const type = useNavigationType();
  seen = { path: location.pathname, type };
  return <button type="button" onClick={goBack}>Back</button>;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
// BrowserRouter writes the step it is on into history.state.idx; MemoryRouter does not, so the
// tests state it the way the browser would have.
function mount(entries: string[], index: number, fallback: string, replace?: boolean) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<MemoryRouter initialEntries={entries} initialIndex={index}><Page fallback={fallback} replace={replace} /></MemoryRouter>));
}
function pressBack() {
  act(() => host!.querySelector('button')!.click());
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  window.history.replaceState(null, '');
});

describe('useGoBack', () => {
  it('steps back through the app history when there is some, so the page left keeps its place', () => {
    window.history.replaceState({ idx: 1 }, '');
    mount(['/market', '/market/category/tenis_sapatilhas'], 1, '/market');
    pressBack();
    expect(seen).toEqual({ path: '/market', type: 'POP' });
  });

  it('with replace, a page opened from a link gives its place to the fallback, so Back cannot bounce between the two', () => {
    window.history.replaceState({ idx: 0 }, '');
    mount(['/market/aaaaaaaa-0000-4000-8000-000000000001'], 0, '/market/category/tenis_sapatilhas', true);
    pressBack();
    expect(seen).toEqual({ path: '/market/category/tenis_sapatilhas', type: 'REPLACE' });
  });

  it('without it, the fallback is a new step, as Guardados has always done', () => {
    window.history.replaceState({ idx: 0 }, '');
    mount(['/saved/cart'], 0, '/saved');
    pressBack();
    expect(seen).toEqual({ path: '/saved', type: 'PUSH' });
  });
});

// Every page's bar (the owner, 2026-11-06: Back returns to the page the member came from).
function HeaderPage({ backTo }: { backTo: string }) {
  const location = useLocation();
  const type = useNavigationType();
  seen = { path: location.pathname + location.search, type };
  return <PageHeader backTo={backTo} title="Página" />;
}
function mountHeader(entries: string[], index: number, backTo: string) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<MemoryRouter initialEntries={entries} initialIndex={index}><HeaderPage backTo={backTo} /></MemoryRouter>));
}
const pressHeaderBack = () => act(() => (host!.querySelector('a[aria-label="Back"]') as HTMLAnchorElement).click());

describe('PageHeader backTo', () => {
  it('returns to the page the member came from, not to the fixed parent', () => {
    window.history.replaceState({ idx: 1 }, '');
    mountHeader(['/search?q=vistos', '/jobs/j1'], 1, '/jobs');
    pressHeaderBack();
    expect(seen).toEqual({ path: '/search?q=vistos', type: 'POP' });
  });

  it('goes to the parent only when the page is where the tab began, in its place', () => {
    window.history.replaceState({ idx: 0 }, '');
    mountHeader(['/jobs/j1'], 0, '/jobs');
    pressHeaderBack();
    expect(seen).toEqual({ path: '/jobs', type: 'REPLACE' });
  });

  it('keeps the parent as the link address, for a new tab or a long press', () => {
    window.history.replaceState({ idx: 1 }, '');
    mountHeader(['/', '/jobs/j1'], 1, '/jobs');
    expect(host!.querySelector('a[aria-label="Back"]')!.getAttribute('href')).toBe('/jobs');
  });
});

function ScreenPage() {
  const screenBack = useScreenBack();
  const location = useLocation();
  const navigate = useNavigate();
  seen = { path: location.pathname + location.search, type: useNavigationType() };
  return <button type="button" onClick={() => screenBack(() => navigate('/settings'))}>Back</button>;
}

describe('useScreenBack', () => {
  it('a screen opened from another page goes back to that page', () => {
    window.history.replaceState({ idx: 1 }, '');
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(<MemoryRouter initialEntries={['/settings?section=help', '/settings?section=report']} initialIndex={1}><ScreenPage /></MemoryRouter>));
    pressBack();
    expect(seen.path).toBe('/settings?section=help');
  });

  it('a screen the tab opened on closes to its page\'s list', () => {
    window.history.replaceState({ idx: 0 }, '');
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(<MemoryRouter initialEntries={['/settings?section=report']} initialIndex={0}><ScreenPage /></MemoryRouter>));
    pressBack();
    expect(seen.path).toBe('/settings');
  });
});

// The platform menu: Back closes it instead of leaving the page under it.
describe('useBackDismiss', () => {
  let back: BackDismiss | null = null;
  let closes = 0;
  function Overlay({ open, onClose }: { open: boolean; onClose: () => void }) {
    back = useBackDismiss(open, onClose);
    return null;
  }
  /** jsdom traverses history in a task of its own, as a browser does — a slow one on a loaded machine. */
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 150)));
  const page = { usr: null, key: 'page1', idx: 3 };
  // An overlay still open at the end gives its step back as it unmounts; that Back must land before
  // the next test writes its own history.
  afterEach(async () => {
    act(() => root?.unmount());
    root = null;
    await settle();
  });

  function Host({ strict = false }: { strict?: boolean }) {
    const [open, setOpen] = React.useState(true);
    const overlay = <Overlay open={open} onClose={() => { closes += 1; setOpen(false); }} />;
    return strict ? <StrictMode>{overlay}</StrictMode> : overlay;
  }
  function mountOverlay(strict = false) {
    closes = 0;
    window.history.replaceState(page, '');
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(<Host strict={strict} />));
  }

  it('holds one marked step over the page while open, one ahead of it like a router step', () => {
    mountOverlay();
    expect(window.history.state).toMatchObject({ key: 'page1', idx: 4, overlayStep: true });
    expect(back!.holdsStep()).toBe(true);
  });

  it('closes on Back, and the page under it is where Back lands', async () => {
    mountOverlay();
    act(() => window.history.back());
    await settle();
    expect(closes).toBe(1);
    expect(window.history.state).toEqual(page);
  });

  it('its own Back button takes the same step the hardware key takes', async () => {
    mountOverlay();
    act(() => back!.back());
    await settle();
    expect(closes).toBe(1);
    expect(window.history.state).toEqual(page);
  });

  it('gives the step back when it is closed another way, so no Back is left that does nothing', async () => {
    mountOverlay();
    act(() => back!.closeThen(() => {}));
    await settle();
    expect(closes).toBe(1);
    expect(window.history.state).toEqual(page);
  });

  it('runs what closed it only once the step is gone, so it can navigate from a clean history', async () => {
    mountOverlay();
    let stateWhenRun: unknown = 'not run';
    act(() => back!.closeThen(() => { stateWhenRun = window.history.state; }));
    expect(stateWhenRun).toBe('not run');
    await settle();
    expect(stateWhenRun).toEqual(page);
  });

  it('leaves history alone when a link inside replaced the step with the page it opened', async () => {
    mountOverlay();
    window.history.replaceState({ usr: null, key: 'jobs', idx: 4 }, '');
    expect(back!.holdsStep()).toBe(false);
    act(() => back!.closeThen(() => {}));
    await settle();
    expect(window.history.state).toEqual({ usr: null, key: 'jobs', idx: 4 });
  });

  it('survives StrictMode running its effect twice: one step, still open', async () => {
    mountOverlay(true);
    await settle();
    expect(closes).toBe(0);
    expect(window.history.state).toMatchObject({ key: 'page1', idx: 4, overlayStep: true });
    act(() => window.history.back());
    await settle();
    expect(closes).toBe(1);
    expect(window.history.state).toEqual(page);
  });
});
