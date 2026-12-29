// @vitest-environment jsdom
/**
 * Relationships ("Namoro & Amizade"): discovery and mutual matches.
 *
 * The database answers discovery and matches (20261005311000 / 20261005312000). External
 * messaging and social handles are no longer collected or shown — contact after a match is
 * the platform chat only.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Call = { kind: 'rpc' | 'from'; name: string; op: string; filters: Array<[string, unknown]>; row?: unknown };
const state = vi.hoisted(() => ({
  discover: [] as unknown[],
  matches: [] as unknown[],
  /** The caller's own dating_profiles row. */
  mine: null as Record<string, unknown> | null,
  likeError: null as unknown,
  discoverError: null as unknown,
  calls: [] as Call[],
  toasts: [] as Array<{ message: string; type: string }>,
  // Stable identities: the page's loader depends on `user`, so a new object per render
  // would reload forever.
  auth: { user: { id: 'me' }, profile: { full_name: 'Eu', current_city: 'Luanda', country: 'Angola' } },
  // The page asks the dictionary for every word; the keys read back as themselves, but for the two
  // messages that name a person, which carry the {name} the page fills in.
  words: { relConnectedWith: 'Connected with {name}!', relInterestSent: 'Your interest was sent to {name}!' } as Record<string, string>,
  language: { t: (key: string) => state.words[key] ?? key, language: 'pt' },
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const call: Call = { kind: 'from', name: table, op: 'select', filters: [] };
      state.calls.push(call);
      const answer = () => (table === 'dating_likes' ? { data: [], error: null } : { data: state.mine, error: null });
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
      if (fn === 'dating_discover' && state.discoverError) return { data: null, error: state.discoverError };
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
// The bar is only its Back control here: what the page does when it is pressed is what is tested.
vi.mock('../components/ui/PageHeader', () => ({
  PageHeader: ({ onBack, backTo }: { onBack?: () => void; backTo?: string }) =>
    React.createElement('button', { 'aria-label': 'Back', 'data-back-to': backTo, onClick: onBack }),
}));
vi.mock('../components/ui/PageFilters', () => ({
  PageFilterBar: ({ children }: { children?: React.ReactNode }) => React.createElement('div', null, children),
  filterSelectClassName: '',
}));

import { RelationshipsPage } from './RelationshipsPage';
import { setDatingParticipating } from '../hooks/useDatingParticipating';
import { queryKeys } from '../lib/queryKeys';

const person = (id: string, name: string | null, extra: Record<string, unknown> = {}, profile: Record<string, unknown> = {}) => ({
  user_id: id,
  looking_for: 'both',
  interests: ['viagens'],
  profile: { id, full_name: name, avatar_url: null, bio: `Bio de ${name}`, gender: null, birth_date: null, origin_city: null, origin_country: null, current_city: 'Luanda', country: 'Angola', ...profile },
  ...extra,
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const settle = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const click = async (element: Element | undefined) => {
  await act(async () => { element?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const back = () => click(host.querySelector('[aria-label="Back"]') ?? undefined);
const button = (text: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes(text));
const contactLinks = () => Array.from(host.querySelectorAll('a'))
  .map((a) => a.getAttribute('href') ?? '')
  .filter((href) => href.includes('wa.me') || href.includes('instagram.com'));
const mount = async (client = new QueryClient(), entry = '/relationships?section=discover') => {
  await act(async () => {
    root.render(React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(MemoryRouter, { initialEntries: [entry] }, React.createElement(RelationshipsPage)),
    ));
  });
  await settle();
};

beforeEach(() => {
  Object.assign(state, { discover: [], matches: [], mine: null, likeError: null, discoverError: null, calls: [], toasts: [] });
  window.scrollTo = vi.fn();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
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
  it('does not show a specialist badge on a discovery card', async () => {
    state.discover = [person('b', 'Beatriz', {}, { is_verified: true, business_id: 'page-1' })];
    await mount(new QueryClient(), '/relationships?section=discover');
    expect(host.textContent).toContain('Beatriz');
    expect(host.textContent).not.toMatch(/verified|verificado|badge/i);
    expect(host.querySelector('[data-verified], .verified-badge')).toBeNull();
  });

  it('never shows external contact links — contact is only the platform chat', async () => {
    state.discover = [person('b', 'Beatriz')];
    state.matches = [person('c', 'Carla', { whatsapp: '+244 900 000 003', instagram: 'carla.ao' })];
    await mount(new QueryClient(), '/relationships');

    // The page opens on its list, not on the people.
    expect(host.textContent).not.toContain('Beatriz');
    await click(button('relDiscover'));
    expect(host.textContent).toContain('Beatriz');
    expect(contactLinks()).toEqual([]);

    await back();
    await click(button('relConnections'));
    expect(host.textContent).toContain('Carla');
    expect(contactLinks()).toEqual([]);
    expect(host.querySelector('a[href*="/messages?type=user&id=c"]')).toBeTruthy();
  });

  it('shows a connection that left discovery, with platform chat only', async () => {
    state.matches = [person('c', 'Carla', { looking_for: null, interests: [], whatsapp: null, instagram: null })];
    await mount(new QueryClient(), '/relationships?section=connections');
    expect(host.textContent).toContain('Carla');
    expect(contactLinks()).toEqual([]);
  });
});

describe('what a person is called and described', () => {
  it('says gender and a missing name through the dictionary, not in a language of its own', async () => {
    state.discover = [person('e', null, {}, { gender: 'feminino' }), person('f', 'Fernando', {}, { gender: 'masculino' })];
    await mount();
    expect(host.textContent).toContain('unknownUser');
    expect(host.textContent).toContain('relTagBoth · female');
    expect(host.textContent).toContain('relTagBoth · male');
  });

  it('filters by the stored gender while the options read as the dictionary words', async () => {
    state.discover = [person('f', 'Fernando', {}, { gender: 'masculino' })];
    await mount();
    const options = Array.from(host.querySelectorAll('option')).map((option) => [option.value, option.textContent]);
    expect(options).toContainEqual(['feminino', 'female']);
    expect(options).toContainEqual(['masculino', 'male']);
    expect(options).toContainEqual(['all', 'relBoth']);
  });
});

describe('sending an interest', () => {
  it('records it and, when the database says it is mutual, opens the connection for platform chat', async () => {
    state.discover = [person('b', 'Beatriz')];
    await mount();
    expect(contactLinks()).toEqual([]);

    // Beatriz had already sent hers: after ours the database returns the connection.
    state.matches = [person('b', 'Beatriz', { whatsapp: '+244900000002', instagram: 'bia' })];
    state.calls = [];
    await click(button('relConnect'));

    expect(state.calls.find((c) => c.op === 'upsert')).toMatchObject({ name: 'dating_likes', row: { liker_id: 'me', liked_id: 'b' } });
    // Whether it is mutual is asked of the database — never read from interests received.
    expect(state.calls.some((c) => c.kind === 'rpc' && c.name === 'dating_matches')).toBe(true);
    expect(state.calls.some((c) => c.kind === 'from' && c.filters.some(([column]) => column === 'liked_id'))).toBe(false);
    expect(state.toasts.some((toast) => toast.message === 'Connected with Beatriz!')).toBe(true);

    await back();
    await click(button('relConnections'));
    expect(contactLinks()).toEqual([]);
    expect(host.querySelector('a[href*="/messages?type=user&id=b"]')).toBeTruthy();
  });

  it('is only an interest while it is one-sided: no connection, no contact', async () => {
    state.discover = [person('b', 'Beatriz')];
    await mount();
    await click(button('relConnect'));
    expect(state.toasts.some((toast) => toast.message.startsWith('Connected with'))).toBe(false);
    await back();
    await click(button('relConnections'));
    expect(contactLinks()).toEqual([]);
  });

  it('removes the card when the database answers that the profile is not available', async () => {
    state.discover = [person('b', 'Beatriz')];
    await mount();
    state.likeError = { code: '409', hint: 'dating_unavailable', message: 'This profile is not available.' };
    await click(button('relConnect'));
    expect(state.toasts).toEqual([{ message: 'relUnavailable', type: 'error' }]);
    expect(host.textContent).not.toContain('Beatriz');
  });

  it('says so when too many interests were sent', async () => {
    state.discover = [person('b', 'Beatriz')];
    await mount();
    state.likeError = { code: '429', hint: 'rate_limited', message: 'Too many requests. Please slow down.' };
    await click(button('relConnect'));
    expect(state.toasts).toEqual([{ message: 'relTooMany', type: 'error' }]);
    expect(host.textContent).toContain('Beatriz');
  });
});

/**
 * Whether the person is discoverable is Settings' switch (dating_profiles.participating). It
 * writes only that column and the shared entry (hooks/useDatingParticipating.ts); this page used
 * to keep a copy of it in its own cached row and save it back with every field it saved — so
 * reopening it after turning Relationship Mode off, and touching any field, made the person
 * discoverable again without their choosing it.
 */
describe('the discoverability switch belongs to Settings', () => {
  const selectLookingFor = async (value: string) => {
    const select = host.querySelector('select');
    if (!select) throw new Error('looking-for select not found');
    await act(async () => {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
  };

  it('stays off after Settings turns it off, when this page is opened again and a field is saved', async () => {
    state.mine = { user_id: 'me', participating: true, looking_for: 'both', interests: ['viagens'], whatsapp: null, instagram: null };
    const client = new QueryClient();
    await mount(client, '/relationships?section=preferences');
    expect(host.textContent).toContain('relationshipModeVisible');

    // Settings turns Relationship Mode off: the row's participating, and the entry it shares.
    act(() => root.unmount());
    state.mine = { ...state.mine, participating: false };
    setDatingParticipating(client, 'me', false);

    // Opened again while its own copy of the row is still cached (the warm path).
    root = createRoot(host);
    state.calls = [];
    await mount(client, '/relationships?section=preferences');
    expect(host.textContent).toContain('relationshipModeHidden');
    expect(host.textContent).not.toContain('relationshipModeVisible');

    await selectLookingFor('dating');
    const saved = state.calls.find((call) => call.name === 'dating_profiles' && call.op === 'upsert');
    expect(saved?.row).toMatchObject({ user_id: 'me', looking_for: 'dating' });
    expect(saved?.row).not.toHaveProperty('participating');
    expect(client.getQueryData(queryKeys.dating.participating('me'))).toBe(false);
  });

  it('never writes it when a field is saved for someone without a row yet: a new row starts hidden', async () => {
    await mount(new QueryClient(), '/relationships?section=preferences');
    expect(host.textContent).toContain('relationshipModeHidden');
    await selectLookingFor('friendship');
    const saved = state.calls.find((call) => call.name === 'dating_profiles' && call.op === 'upsert');
    expect(saved?.row).toMatchObject({ user_id: 'me', looking_for: 'friendship' });
    expect(saved?.row).not.toHaveProperty('participating');
  });
});

/**
 * The page is a list and a screen per row, as Settings is (owner, 2026-11-01): ?section= names the
 * screen, anything else is the list, Back returns to it, and a draft is not lost silently.
 */
describe('the list and its screens', () => {
  it('lists the screens with how many people each holds, and opens one by its row', async () => {
    state.discover = [person('b', 'Beatriz'), person('d', 'Diana')];
    state.matches = [person('c', 'Carla')];
    await mount(new QueryClient(), '/relationships');
    expect(button('relDiscover')?.textContent).toContain('2');
    expect(button('relConnections')?.textContent).toContain('1');
    // The relationship profile's rows live in Settings › Modo Relacionamento now (the owner, 2026-11-06).
    expect(button('relInterests')).toBeUndefined();
    expect(button('relPreview')).toBeUndefined();
    await click(button('relConnections'));
    expect(host.textContent).toContain('Carla');
    expect(button('relDiscover')).toBeUndefined();
  });

  // Back goes to the page the member came from (useScreenBack); BrowserRouter writes the step into
  // history.state.idx, which MemoryRouter does not, so each test states it as the browser would.
  const openInterests = async (entries: string[], index: number) => {
    let where = '';
    const Probe = () => {
      const location = useLocation();
      where = `${location.pathname}${location.search}`;
      return null;
    };
    window.history.replaceState({ idx: index }, '');
    await act(async () => {
      root.render(React.createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        React.createElement(MemoryRouter, { initialEntries: entries, initialIndex: index }, React.createElement(RelationshipsPage), React.createElement(Probe)),
      ));
    });
    await settle();
    expect(host.querySelector('input[placeholder]')).not.toBeNull();
    await back();
    window.history.replaceState(null, '');
    return where;
  };

  it('a profile screen opened from Settings goes back to Settings, not to this list', async () => {
    expect(await openInterests(['/settings?section=relationship', '/relationships?section=interests'], 1)).toBe('/settings?section=relationship');
  });

  it('a profile screen the tab opened on (a shared link) goes back to this list', async () => {
    expect(await openInterests(['/relationships?section=interests'], 0)).toBe('/relationships');
  });

  it('ignores a section it does not know and shows the list', async () => {
    await mount(new QueryClient(), '/relationships?section=nope');
    expect(button('relDiscover')).toBeDefined();
  });

  it('goes back to the list from a screen', async () => {
    await mount(new QueryClient(), '/relationships?section=connections');
    expect(button('relDiscover')).toBeUndefined();
    await back();
    expect(button('relDiscover')).toBeDefined();
  });

  it('opens account edit (/profile/edit) from Dados do perfil, not Settings', async () => {
    await mount(new QueryClient(), '/relationships?section=details');
    const edit = Array.from(host.querySelectorAll('a')).find((a) => a.textContent?.includes('relEditInProfile'));
    expect(edit?.getAttribute('href')).toBe('/profile/edit');
  });

  it('asks before leaving the interests screen with an interest typed but not added', async () => {
    await mount(new QueryClient(), '/relationships?section=interests');
    const field = host.querySelector('input') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, 'surf');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await back();
    expect(window.confirm).toHaveBeenCalledWith('discardChanges');
    expect(button('relDiscover')).toBeUndefined();
    await back();
    expect(button('relDiscover')).toBeDefined();
  });

  it('says in red that the people could not be loaded, and tries again on request', async () => {
    state.discoverError = { message: 'boom' };
    await mount();
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('relLoadError');
    expect(alert?.querySelector('p')?.className).toContain('text-error');
    state.discoverError = null;
    state.discover = [person('b', 'Beatriz')];
    await click(button('retry'));
    expect(host.textContent).toContain('Beatriz');
  });
});
