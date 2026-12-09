// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BottomNav, Sidebar } from './Navigation';
import { SaveToCollectionHost } from './saved/SaveToCollectionHost';
import { dismissSavePrompt, openSaveToCollection, promptSaveToCollection } from '../lib/savePrompt';

/**
 * Two reads every launch used to make for every session, for things almost nobody opened
 * (measured 2026-10-11..15): the "Guardar em" sheet's collections (list_saved_collections, 71 of
 * 77 the first call of their page lifetime) and whether the menu shows "Namoro & Amizade"
 * (dating_profiles, 64 of 85). Both now wait until the sheet or the menu is opened. The tree here
 * is what App.tsx mounts above the routes for a signed-in member on '/'.
 */

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { rpc: mocks.rpc, from: mocks.from } }));
vi.mock('../lib/AuthContext', () => {
  const user = { id: 'viewer' };
  const auth = { session: { user, access_token: 'jwt' }, user, profile: { id: 'viewer' }, worker: null, signOut: () => undefined };
  return { useAuth: () => auth };
});
vi.mock('../lib/LanguageContext', () => {
  const language = { t: (key: string) => key, language: 'pt', setLanguage: () => undefined, translateValue: (value: string) => value };
  return { useLanguage: () => language, SUPPORTED_LANGUAGES: ['pt', 'en'] };
});
vi.mock('../lib/ThemeContext', () => ({ useTheme: () => ({ theme: 'dark', setTheme: () => undefined }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: () => undefined }) }));
vi.mock('../hooks/useUnreadCounts', () => ({ useUnreadCounts: () => ({ hasNewMessages: false, hasNewNotifications: false, unreadMessagesCount: null, unreadNotificationsCount: null, refresh: () => {} }) }));
vi.mock('../lib/routePrefetch', () => ({ prefetchRoute: () => undefined, prefetchOnIdle: () => undefined, prefetchHomeOnIdle: () => undefined }));
vi.mock('./menu/useIsPhone', () => ({ useIsPhone: () => true }));
vi.mock('./menu/menuModel', () => ({ buildMenuPages: () => [] }));
vi.mock('./menu/ControlCenter', () => ({
  ControlCenter: ({ open, variant }: { open: boolean; variant: string }) => (open ? <div data-control-center={variant} /> : null),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** Any PostgREST read: every filter returns the chain; a row only for the dating switch. */
function tableRead(table: string) {
  const answer = { data: table === 'dating_profiles' ? { participating: true } : null, error: null };
  const chain: Record<string, unknown> = {
    then: (resolve: (value: typeof answer) => unknown) => Promise.resolve(answer).then(resolve),
    maybeSingle: () => Promise.resolve(answer),
  };
  for (const method of ['select', 'eq', 'in', 'is', 'order', 'limit']) chain[method] = () => chain;
  return chain;
}

const collectionReads = () => mocks.rpc.mock.calls.filter(([name]) => name === 'list_saved_collections').length;
const datingReads = () => mocks.from.mock.calls.filter(([table]) => table === 'dating_profiles').length;

function AppChrome() {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <>
      <SaveToCollectionHost />
      <Sidebar isOpen={menuOpen} onClose={() => setMenuOpen(false)} />
      <BottomNav onMenuClick={() => setMenuOpen((open) => !open)} />
    </>
  );
}

let client: QueryClient;
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;

async function settle() {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  }
}

async function boot() {
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/']}><AppChrome /></MemoryRouter>
    </QueryClientProvider>,
  ));
  await settle();
}

async function expandFooter() {
  const fab = host.querySelector<HTMLButtonElement>('button[aria-label="footerNavOpen"]');
  if (!fab) throw new Error('footer FAB not found');
  await act(async () => { fab.click(); });
  await settle();
}

async function menuButton(): Promise<HTMLButtonElement> {
  await expandFooter();
  const button = host.querySelector<HTMLButtonElement>('button[aria-label="menu"]');
  if (!button) throw new Error('menu button not found');
  return button;
}

async function press(button: HTMLElement) {
  await act(async () => { button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); });
  await settle();
  await act(async () => { button.click(); });
  await settle();
}

beforeEach(() => {
  mocks.rpc.mockReset().mockResolvedValue({ data: [], error: null });
  mocks.from.mockReset().mockImplementation(tableRead);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => { dismissSavePrompt(); root.unmount(); });
  client.clear();
  host.remove();
});

describe('a launch on "/" reads neither the collections nor the dating switch', () => {
  it('asks for the collections once, when the "Guardar em" sheet opens', async () => {
    await boot();
    expect(collectionReads()).toBe(0);
    await act(async () => { openSaveToCollection({ type: 'post', targetId: 'p1' }); });
    await settle();
    expect(collectionReads()).toBe(1);
  });

  it('a save asks for nothing; pressing the snackbar\'s "Guardar na coleção" asks once, and opening the sheet nothing more', async () => {
    await boot();
    // A save raises the snackbar — after every save, every Shorts save among them.
    await act(async () => { promptSaveToCollection({ type: 'short', targetId: 's1' }); });
    await settle();
    expect(collectionReads()).toBe(0);
    const action = [...document.body.querySelectorAll('button')].find((button) => button.textContent === 'savedSaveToCollection');
    if (!action) throw new Error('snackbar action not found');
    // The finger lands: the sheet's list is asked for before the tap opens it.
    await act(async () => { action.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); });
    await settle();
    expect(collectionReads()).toBe(1);
    await act(async () => { action.click(); });
    await settle();
    expect(collectionReads()).toBe(1);
  });

  it('asks for the dating switch once, on the menu button press, and never again while it is fresh', async () => {
    await boot();
    expect(datingReads()).toBe(0);
    await press(await menuButton());
    expect(host.querySelector('[data-control-center="phone"]')).not.toBeNull();
    expect(datingReads()).toBe(1);
    await press(await menuButton()); // closes
    await press(await menuButton()); // opens again
    expect(datingReads()).toBe(1);
    expect(collectionReads()).toBe(0);
  });

  it('asks once when the menu opens without a press first (a keyboard)', async () => {
    await boot();
    expect(datingReads()).toBe(0);
    const button = await menuButton();
    await act(async () => { button.click(); });
    await settle();
    expect(datingReads()).toBe(1);
  });
});
