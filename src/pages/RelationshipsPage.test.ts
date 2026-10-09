// @vitest-environment jsdom
/**
 * Relationships ("Namoro & Amizade"): whose contacts reach the page.
 *
 * Before 2026-10-05 the page selected `whatsapp` and `instagram` of every participant
 * straight from `dating_profiles`, and worked out connections by reading the interests other
 * people had sent. The database now answers both questions itself
 * (supabase/migrations/20261005311000 and 20261005312000): discovery carries no contacts, and
 * only a mutual interest carries them. These pin the page to that — it asks the two
 * functions, reads nobody else's rows, and shows a contact only where the database gave one.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Call = { kind: 'rpc' | 'from'; name: string; op: string; filters: Array<[string, unknown]>; row?: unknown };
const state = vi.hoisted(() => ({
  discover: [] as unknown[],
  matches: [] as unknown[],
  likeError: null as unknown,
  calls: [] as Call[],
  toasts: [] as Array<{ message: string; type: string }>,
  // Stable identities: the page's loader depends on `user`, so a new object per render
  // would reload forever.
  auth: { user: { id: 'me' }, profile: { full_name: 'Eu', current_city: 'Luanda', country: 'Angola' } },
  language: { t: (key: string) => key, language: 'pt' },
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const call: Call = { kind: 'from', name: table, op: 'select', filters: [] };
      state.calls.push(call);
      const answer = () => (table === 'dating_likes' ? { data: [], error: null } : { data: null, error: null });
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (column: string, value: unknown) => { call.filters.push([column, value]); return chain; },
        neq: (column: string, value: unknown) => { call.filters.push([`not:${column}`, value]); return chain; },
        in: (column: string, value: unknown) => { call.filters.push([`in:${column}`, value]); return chain; },
        maybeSingle: async () => answer(),
        upsert: async (row: unknown) => {
          call.op = 'upsert';
          call.row = row;
          return { error: table === 'dating_likes' ? state.likeError : null };
        },
        // The page awaits some builders directly.
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(answer()).then(resolve),
      };
      return chain;
    },
    rpc: async (fn: string) => {
      state.calls.push({ kind: 'rpc', name: fn, op: 'rpc', filters: [] });
      return { data: fn === 'dating_discover' ? state.discover : state.matches, error: null };
    },
  },
}));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => state.auth }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => state.language }));
vi.mock('../lib/ToastContext', () => ({
  useToast: () => ({ addToast: (message: string, type: string) => { state.toasts.push({ message, type }); } }),
}));
// Plain elements instead of animated ones: with a real exit animation the tab being left
// stays mounted until it finishes, and the test would be asserting on a transition.
vi.mock('motion/react', async () => {
  const { createElement, forwardRef } = await import('react');
  const plain = (tag: string) => forwardRef<HTMLElement, Record<string, unknown>>((props, ref) => {
    const { initial: _i, animate: _a, exit: _e, transition: _t, whileHover: _h, whileTap: _w, layout: _l, ...rest } = props;
    return createElement(tag, { ...rest, ref });
  });
  const cache = new Map<string, ReturnType<typeof plain>>();
  return {
    motion: new Proxy({}, {
      get: (_target, tag: string) => {
        if (!cache.has(tag)) cache.set(tag, plain(tag));
        return cache.get(tag);
      },
    }),
    AnimatePresence: ({ children }: { children?: unknown }) => children ?? null,
  };
});
vi.mock('../components/ui/PageHeader', () => ({ PageHeader: () => null }));
vi.mock('../components/ui/PageFilters', () => ({
  PageFilterBar: ({ children }: { children?: React.ReactNode }) => React.createElement('div', null, children),
  filterSelectClassName: '',
}));

import { RelationshipsPage } from './RelationshipsPage';

const person = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  user_id: id,
  looking_for: 'both',
  interests: ['viagens'],
  profile: { id, full_name: name, avatar_url: null, bio: `Bio de ${name}`, gender: null, birth_date: null, origin_city: null, origin_country: null, current_city: 'Luanda', country: 'Angola' },
  ...extra,
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const settle = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const click = async (element: Element | undefined) => {
  await act(async () => { element?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const button = (text: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes(text));
const contactLinks = () => Array.from(host.querySelectorAll('a'))
  .map((a) => a.getAttribute('href') ?? '')
  .filter((href) => href.includes('wa.me') || href.includes('instagram.com'));
const mount = async () => {
  await act(async () => {
    root.render(React.createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      React.createElement(MemoryRouter, null, React.createElement(RelationshipsPage)),
    ));
  });
  await settle();
};

beforeEach(() => {
  Object.assign(state, { discover: [], matches: [], likeError: null, calls: [], toasts: [] });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('what the page asks for', () => {
  it('asks the database for discovery and connections, and reads no one else\'s rows', async () => {
    await mount();
    expect(state.calls.filter((c) => c.kind === 'rpc').map((c) => c.name).sort()).toEqual(['dating_discover', 'dating_matches']);
    // The only table reads are the caller's own row and the interests the caller sent.
    expect(state.calls.filter((c) => c.kind === 'from').map((c) => [c.name, c.filters])).toEqual([
      ['dating_profiles', [['user_id', 'me']]],
      ['dating_likes', [['liker_id', 'me']]],
    ]);
  });
});

describe('where a contact appears', () => {
  it('shows a discovered person without contacts, and a connection with the ones the database handed over', async () => {
    state.discover = [person('b', 'Beatriz')];
    state.matches = [person('c', 'Carla', { whatsapp: '+244 900 000 003', instagram: 'carla.ao' })];
    await mount();

    expect(host.textContent).toContain('Beatriz');
    expect(contactLinks()).toEqual([]);

    await click(button('Minhas Conexões'));
    expect(host.textContent).toContain('Carla');
    expect(contactLinks().sort()).toEqual(['https://wa.me/244900000003', 'https://www.instagram.com/carla.ao/']);
  });

  it('shows a connection that left discovery, with no contact at all', async () => {
    state.matches = [person('c', 'Carla', { looking_for: null, interests: [], whatsapp: null, instagram: null })];
    await mount();
    await click(button('Minhas Conexões'));
    expect(host.textContent).toContain('Carla');
    expect(contactLinks()).toEqual([]);
  });
});

describe('sending an interest', () => {
  it('records it and, when the database says it is mutual, shows the connection with its contacts', async () => {
    state.discover = [person('b', 'Beatriz')];
    await mount();
    expect(contactLinks()).toEqual([]);

    // Beatriz had already sent hers: after ours the database returns the connection.
    state.matches = [person('b', 'Beatriz', { whatsapp: '+244900000002', instagram: 'bia' })];
    state.calls = [];
    await click(button('Conectar'));

    expect(state.calls.find((c) => c.op === 'upsert')).toMatchObject({ name: 'dating_likes', row: { liker_id: 'me', liked_id: 'b' } });
    // Whether it is mutual is asked of the database — never read from interests received.
    expect(state.calls.some((c) => c.kind === 'rpc' && c.name === 'dating_matches')).toBe(true);
    expect(state.calls.some((c) => c.kind === 'from' && c.filters.some(([column]) => column === 'liked_id'))).toBe(false);
    expect(state.toasts.some((toast) => toast.message.includes('Conexão estabelecida com Beatriz'))).toBe(true);

    await click(button('Minhas Conexões'));
    expect(contactLinks().sort()).toEqual(['https://wa.me/244900000002', 'https://www.instagram.com/bia/']);
  });

  it('is only an interest while it is one-sided: no connection, no contact', async () => {
    state.discover = [person('b', 'Beatriz')];
    await mount();
    await click(button('Conectar'));
    expect(state.toasts.some((toast) => toast.message.includes('Conexão estabelecida'))).toBe(false);
    await click(button('Minhas Conexões'));
    expect(contactLinks()).toEqual([]);
  });

  it('removes the card when the database answers that the profile is not available', async () => {
    state.discover = [person('b', 'Beatriz')];
    await mount();
    state.likeError = { code: '409', hint: 'dating_unavailable', message: 'This profile is not available.' };
    await click(button('Conectar'));
    expect(state.toasts).toEqual([{ message: 'Este perfil já não está disponível.', type: 'error' }]);
    expect(host.textContent).not.toContain('Beatriz');
  });

  it('says so when too many interests were sent', async () => {
    state.discover = [person('b', 'Beatriz')];
    await mount();
    state.likeError = { code: '429', hint: 'rate_limited', message: 'Too many requests. Please slow down.' };
    await click(button('Conectar'));
    expect(state.toasts).toEqual([{ message: 'Enviou demasiados interesses. Tente novamente mais tarde.', type: 'error' }]);
    expect(host.textContent).toContain('Beatriz');
  });
});
