// @vitest-environment jsdom
/**
 * What opening a profile costs the database, counted on the real page.
 *
 * ProfilePage runs as the router mounts it; only the network is fake. Every PostgREST read and
 * every RPC is recorded, and a read of a table the page is not expected to touch comes back as an
 * error (and is still counted). The geography reference and the Worker's profile view are answered
 * by a fake `fetch`: they are Worker routes, not direct database requests, so they are not counted.
 *
 * Your own profile is the row the session already holds, so it is never read again; the posts
 * grid carries its own count; reposts, the three sidebar cards and the attendance read wait for
 * what draws them (or are gone); and a profile hidden by a block never has its groups asked for.
 * A session with no row yet asks for it once, under the skeleton — never "not found"; someone
 * else's reposts come with the Worker's view the grid already got; and in a brownout the side
 * reads are asked once.
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider, type DefaultOptions } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const VIEWER = 'aaaaaaaa-0000-4000-8000-000000000001';
const OTHER = 'bbbbbbbb-0000-4000-8000-000000000002';

interface Read {
  table: string;
  select: string;
  options: Record<string, unknown> | undefined;
  single: boolean;
  /** Every other call on the chain, in order: [method, ...arguments]. */
  calls: unknown[][];
}

const net = vi.hoisted(() => ({
  reads: [] as Read[],
  rpc: [] as string[],
  /** What get_profile_by_id answers for OTHER: null is a block in either direction (or deleted). */
  otherProfile: null as Record<string, unknown> | null,
  /** The viewer's own business, if any. */
  business: null as Record<string, unknown> | null,
  /** The newest pending-or-rejected activation request. */
  activation: null as Record<string, unknown> | null,
  /** Tables whose reads time out, as Postgres answers under load (an unrecognised error, so retried). */
  failing: new Set<string>(),
}));

/**
 * The session's own row, as profiles_private hands it over: with the columns the page must not hold.
 *
 * `missing` with `loading` false is an account read that failed, or that the 8 s failsafe gave up
 * on: the session holds no row. `refreshProfile` is the page asking for it again, and `set` is
 * AuthContext's state changing — whoever reads it renders again.
 */
const auth = vi.hoisted(() => ({
  loading: false,
  missing: false,
  refreshProfile: (() => Promise.resolve()) as (options?: { ifMissing?: boolean }) => Promise<void>,
  listeners: new Set<() => void>(),
  version: 0,
  set(change: { missing?: boolean; loading?: boolean }) {
    if (change.missing !== undefined) auth.missing = change.missing;
    if (change.loading !== undefined) auth.loading = change.loading;
    auth.version += 1;
    auth.listeners.forEach((listener) => listener());
  },
  profile: {
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    username: 'me',
    full_name: 'Member Me',
    created_at: '2026-01-01T00:00:00Z',
    role: 'user',
    email: 'private-address@example.test',
    status: 'active',
    is_banned: false,
    deactivation_reason: 'private moderation note',
    deactivated_until: null,
    country: null,
    continent: null,
    platform_role: null,
    leadership_country_id: null,
    community_visas: 0,
  } as Record<string, unknown>,
}));

vi.mock('../lib/supabase', () => {
  const answer = (read: Read) => {
    if (net.failing.has(read.table)) {
      return { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } };
    }
    switch (read.table) {
      case 'posts': return { data: [], count: 0, error: null };
      case 'events': return { data: [{ id: 'e1', title: 'Encontro', city: 'Lisboa', venue_name: null, event_date: '2099-01-01', start_time: null, category: null }], error: null };
      case 'reposts':
      case 'turismo_journeys':
      case 'market_items':
      case 'bookings':
        return { data: [], error: null };
      case 'business_profiles':
        return net.business ? { data: net.business, error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } };
      case 'activation_requests': return { data: net.activation, error: null };
      case 'group_members':
        return { data: [{ group: { id: 'g1', name: 'Group One', flag: null, host_country_code: 'PT' } }], error: null };
      // The accompany counters (hooks/useAccompanyRelationship.ts), or the profile row — answered
      // as `profiles` would (no private columns), so a page that reads it still draws, and counted.
      case 'profiles': {
        if (read.select === 'companions_count, accompanying_count') {
          return { data: { companions_count: 0, accompanying_count: 0 }, error: null };
        }
        const { email: _email, status: _status, is_banned: _banned, deactivation_reason: _reason, ...row } = auth.profile;
        return { data: row, error: null };
      }
      default: return { data: null, error: { message: `unexpected read of ${read.table}` } };
    }
  };
  return {
    supabase: {
      auth: {
        getSession: async () => ({ data: { session: { access_token: 'token', user: { id: 'aaaaaaaa-0000-4000-8000-000000000001' } } } }),
      },
      rpc: (name: string) => {
        net.rpc.push(name);
        if (name === 'get_profile_by_id') return Promise.resolve({ data: net.otherProfile, error: null });
        return Promise.resolve({ data: null, error: null });
      },
      from: (table: string) => {
        const read: Read = { table, select: '', options: undefined, single: false, calls: [] };
        net.reads.push(read);
        const chain: unknown = new Proxy({}, {
          get: (_target, prop) => {
            if (prop === 'then') {
              return (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
                Promise.resolve(answer(read)).then(resolve, reject);
            }
            return (...args: unknown[]) => {
              if (prop === 'select') {
                read.select = String(args[0] ?? '');
                read.options = args[1] as Record<string, unknown> | undefined;
              } else {
                read.calls.push([String(prop), ...args]);
              }
              if (prop === 'single' || prop === 'maybeSingle') read.single = true;
              return chain;
            };
          },
        });
        return chain;
      },
    },
  };
});
vi.mock('../lib/AuthContext', async () => {
  const { useSyncExternalStore } = await import('react');
  const subscribe = (listener: () => void) => {
    auth.listeners.add(listener);
    return () => { auth.listeners.delete(listener); };
  };
  // One session object for the whole test, as AuthContext keeps it (reuseSession).
  const session = { user: { id: 'aaaaaaaa-0000-4000-8000-000000000001' }, access_token: 'token' };
  return {
    useAuth: () => {
      useSyncExternalStore(subscribe, () => auth.version);
      return {
        session,
        user: session.user,
        profile: auth.missing ? null : auth.profile,
        loading: auth.loading,
        refreshProfile: auth.refreshProfile,
      };
    },
  };
});
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt', setLanguage: vi.fn() }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: vi.fn() }) }));
vi.mock('../lib/recommendations/signals', () => ({ recordRecEvent: vi.fn(), recordImpressions: vi.fn() }));

import { ProfilePage } from './ProfilePage';
import { clearRouteState } from '../lib/routeState';
import { smartQueryRetry } from '../lib/queryRetry';
import { readSource } from '../test/readSource';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** The geography reference, as the Worker's public route serves it. */
const GEO = {
  continents: [{ id: '1', name: 'Europa' }],
  countries: [{ id: 'c-pt', name: 'Portugal', continent_id: '1' }, { id: 'c-ao', name: 'Angola', continent_id: '2' }],
};

let client: QueryClient;
let root: Root;
let host: HTMLDivElement;

async function settle(ms = 30) {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
}

async function until(predicate: () => boolean) {
  for (let i = 0; i < 200; i++) {
    if (predicate()) return;
    await settle(10);
  }
  throw new Error('The profile did not settle');
}

function reads(table: string): Read[] {
  return net.reads.filter((read) => read.table === table);
}

/** Reads of the profile ROW — the accompany counters (M1's, not this page's) are told apart. */
function profileRowReads(): Read[] {
  return reads('profiles').filter((read) => read.select !== 'companions_count, accompanying_count');
}

/** The viewport, as useMinWidth asks it: jsdom has no matchMedia, which reads as a phone. */
function setDesktop(desktop: boolean) {
  Object.assign(window, {
    matchMedia: desktop
      ? (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })
      : undefined,
  });
}

/**
 * The app's own retry policy (lib/queryClient.ts), with the waits between attempts cut short: an
 * unrecognised Supabase error is retried twice unless the query says otherwise.
 */
const APP_RETRY = { retry: smartQueryRetry, retryDelay: () => 1 };

/** Mounts the page; `settled` waits for what it draws first. */
async function mount(path: string, queries: DefaultOptions['queries'] = { retry: false }) {
  client = new QueryClient({ defaultOptions: { queries } });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/profile/:id" element={<ProfilePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ));
}

async function open(path: string, queries?: DefaultOptions['queries']) {
  await mount(path, queries);
  await until(() => reads('posts').length > 0 || host.textContent!.includes('profileNotFound'));
  // Anything a section would ask for after the page drew has had its chance to.
  await settle(80);
}

/** The page's skeleton (ProfilePageSkeleton) is on screen. */
function skeletonShown(): boolean {
  return host.querySelector('[data-static-shell="profile"]') !== null;
}

/** The Worker's view of OTHER answers, as worker/cache/profileView.ts serves it. */
function viewAnswers(payload: Record<string, unknown>) {
  const answer = vi.fn(async (input: unknown) => {
    const url = String(input);
    if (url.startsWith('/api/profile/view')) return { ok: true, status: 200, json: async () => payload };
    if (url.startsWith('/api/public/reference/geo')) return { ok: true, status: 200, json: async () => GEO };
    return { ok: false, status: 404, json: async () => null };
  });
  Object.assign(globalThis, { fetch: answer });
  return () => answer.mock.calls.filter(([input]) => String(input).startsWith('/api/profile/view')).length;
}

async function openTab(label: string) {
  await act(async () => { host.querySelector<HTMLButtonElement>(`nav button[aria-label="${label}"]`)!.click(); });
  await settle(80);
}

beforeEach(() => {
  net.reads = [];
  net.rpc = [];
  net.otherProfile = null;
  net.business = null;
  net.activation = null;
  net.failing = new Set();
  auth.profile = { ...auth.profile, community_visas: 0, country: null, continent: null };
  auth.loading = false;
  auth.missing = false;
  auth.refreshProfile = vi.fn(() => Promise.resolve());
  clearRouteState();
  setDesktop(false);
  Object.assign(globalThis, {
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    fetch: vi.fn(async (input: unknown) => {
      const url = String(input);
      // The Worker's view refuses (it fails closed when it cannot check a block): the page then
      // asks get_profile_by_id, which is block-aware.
      if (url.startsWith('/api/profile/view')) return { ok: false, status: 503, json: async () => null };
      if (url.startsWith('/api/public/reference/geo')) return { ok: true, status: 200, json: async () => GEO };
      return { ok: false, status: 404, json: async () => null };
    }),
  });
});

afterEach(() => {
  act(() => root?.unmount());
  client?.clear();
  host?.remove();
});

describe('your own profile on a phone, default tab', () => {
  it('reads the posts grid once, with its count, and nothing the screen does not draw', async () => {
    await open('/profile');

    expect(profileRowReads()).toHaveLength(0);
    expect(auth.refreshProfile).not.toHaveBeenCalled();
    expect(reads('posts')).toHaveLength(1);
    expect(reads('posts')[0].options).toEqual({ count: 'exact' });
    for (const table of ['reposts', 'event_participants', 'activation_requests', 'market_items', 'bookings', 'group_members', 'community_groups']) {
      expect(reads(table), table).toHaveLength(0);
    }
  });

  it('holds none of the session row\'s private columns', async () => {
    await open('/profile');

    expect(host.textContent).toContain('Member Me');
    const cached = JSON.stringify(client.getQueryCache().getAll().map((query) => query.state.data));
    expect(cached).not.toContain('private-address@example.test');
    expect(cached).not.toContain('private moderation note');
  });

  it('opening "Sobre" asks for each sidebar card once: groups (one embedded request), market, services', async () => {
    await open('/profile');
    await openTab('about');

    expect(reads('group_members')).toHaveLength(1);
    expect(reads('group_members')[0].select).toContain('group:community_groups!group_members_group_id_fkey!inner(');
    expect(reads('community_groups')).toHaveLength(0);
    expect(reads('market_items')).toHaveLength(1);
    expect(reads('bookings')).toHaveLength(1);
    expect(host.textContent).toContain('r/GroupOne');
  });

  it('opening "Reposts" asks for them then, once', async () => {
    await open('/profile');
    await openTab('reposts');

    expect(reads('reposts')).toHaveLength(1);
  });

  it('the community badge is the row\'s visa count, with no attendance read', async () => {
    auth.profile = { ...auth.profile, community_visas: 2 };
    await open('/profile');

    expect(host.textContent).toContain('inPersonCommunityMember');
    expect(reads('event_participants')).toHaveLength(0);
  });
});

describe('the reactivation request', () => {
  it('is not read for an active business', async () => {
    net.business = { id: 'biz-1', public_id: 'EDX-1', status: 'active', owner_id: VIEWER };
    await open('/profile');

    expect(reads('business_profiles')).toHaveLength(1);
    expect(reads('activation_requests')).toHaveLength(0);
  });

  it('is read once, for its status only, while the business is not active — and a refusal is shown', async () => {
    net.business = { id: 'biz-1', public_id: 'EDX-1', status: 'deactivated', owner_id: VIEWER };
    net.activation = { status: 'rejected' };
    await open('/profile');

    expect(reads('activation_requests')).toHaveLength(1);
    expect(reads('activation_requests')[0].select).toBe('status');
    expect(host.textContent).toContain('activationRejected');
  });
});

describe('someone else\'s profile on a desktop (the sidebar is drawn)', () => {
  it('a blocked profile makes no groups request (nor any other sidebar card\'s)', async () => {
    setDesktop(true);
    net.otherProfile = null;
    await open(`/profile/${OTHER}`);

    expect(host.textContent).toContain('profileNotFound');
    expect(net.rpc).toContain('get_profile_by_id');
    for (const table of ['group_members', 'community_groups', 'market_items', 'event_participants']) {
      expect(reads(table), table).toHaveLength(0);
    }
  });

  it('a profile there is to show has its groups asked for once', async () => {
    setDesktop(true);
    net.otherProfile = { id: OTHER, full_name: 'Someone Else', created_at: '2026-01-01T00:00:00Z', community_visas: 0 };
    await open(`/profile/${OTHER}`);

    expect(host.textContent).toContain('Someone Else');
    expect(reads('group_members')).toHaveLength(1);
    expect(reads('market_items')).toHaveLength(1);
    expect(reads('bookings')).toHaveLength(0);
  });
});

describe('your own profile when the session holds no row', () => {
  it('the startup read failed: the account is asked for once, under the skeleton, and the profile drawn when it lands', async () => {
    auth.missing = true;
    let land!: () => void;
    auth.refreshProfile = vi.fn(() => new Promise<void>((resolve) => {
      // As AuthContext does: the row is set, then the read resolves.
      land = () => { auth.set({ missing: false }); resolve(); };
    }));
    await mount('/profile');
    await settle(80);

    expect(auth.refreshProfile).toHaveBeenCalledTimes(1);
    expect(auth.refreshProfile).toHaveBeenCalledWith({ ifMissing: true });
    expect(host.textContent).not.toContain('profileNotFound');
    expect(skeletonShown()).toBe(true);

    await act(async () => land());
    await until(() => host.textContent!.includes('Member Me'));
    await settle(80);
    expect(auth.refreshProfile).toHaveBeenCalledTimes(1);
    expect(host.textContent).not.toContain('profileNotFound');
  });

  it('a retry that fails too says so and offers to try again — one read per tap, none on its own', async () => {
    auth.missing = true;
    await mount('/profile');
    await settle(80);

    expect(auth.refreshProfile).toHaveBeenCalledTimes(1);
    expect(host.textContent).not.toContain('profileNotFound');
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('errorGeneric');

    await act(async () => {
      [...host.querySelectorAll('button')].find((button) => button.textContent === 'tryAgain')!.click();
    });
    await settle(80);
    expect(auth.refreshProfile).toHaveBeenCalledTimes(2);
  });

  it('still loading: the skeleton and no read of its own; the failsafe clearing `loading` first is no "not found" either', async () => {
    auth.loading = true;
    auth.missing = true;
    await mount('/profile');
    await settle(80);
    expect(skeletonShown()).toBe(true);
    expect(auth.refreshProfile).not.toHaveBeenCalled();

    // The 8 s failsafe gives up while the read is still on its way: the page joins it.
    auth.refreshProfile = vi.fn(() => new Promise<void>(() => { /* the read in flight */ }));
    act(() => auth.set({ loading: false }));
    await settle(80);
    expect(host.textContent).not.toContain('profileNotFound');
    expect(skeletonShown()).toBe(true);
    expect(auth.refreshProfile).toHaveBeenCalledTimes(1);

    // The read lands.
    act(() => auth.set({ missing: false }));
    await until(() => host.textContent!.includes('Member Me'));
    expect(auth.refreshProfile).toHaveBeenCalledTimes(1);
  });
});

describe('someone else\'s profile, with the Worker\'s view answering', () => {
  it('opening "Reposts" asks nothing more: the view the posts grid already got carries them', async () => {
    const viewRequests = viewAnswers({
      profile: { id: OTHER, full_name: 'Someone Else', created_at: '2026-01-01T00:00:00Z', community_visas: 0 },
      posts: [],
      postsCount: 0,
      reposts: [{
        created_at: '2026-10-01T00:00:00Z',
        post: { id: 'post-r1', author_id: 'cccccccc-0000-4000-8000-000000000003', content: 'Reposted words', created_at: '2026-09-01T00:00:00Z', author: { name: 'Third' } },
      }],
      journeys: [],
      businessProfile: null,
    });
    await mount(`/profile/${OTHER}`);
    await until(() => host.textContent!.includes('Someone Else'));
    await settle(80);
    const atOpen = viewRequests();
    expect(atOpen).toBeGreaterThan(0);

    await openTab('reposts');

    // Drawn once the posts tab's exit animation has let it go.
    await until(() => host.querySelector('a[aria-label="Reposted words"]') !== null);
    expect(viewRequests()).toBe(atOpen);
    expect(reads('reposts')).toHaveLength(0);
  });
});

describe('a brownout under the app\'s retry policy', () => {
  it('a failing groups card or cover is asked once, not three times', async () => {
    net.failing = new Set(['group_members', 'events']);
    auth.profile = { ...auth.profile, country: 'portugal', continent: 'Europa' };
    await open('/profile', APP_RETRY);
    await openTab('about');
    await settle(80);

    expect({ events: reads('events').length, groups: reads('group_members').length }).toEqual({ events: 1, groups: 1 });
  });
});

describe('the cover of your own profile', () => {
  it('one events request per open, for the country found in the geography reference — no countries request', async () => {
    auth.profile = { ...auth.profile, country: 'portugal', continent: 'Europa' };
    await open('/profile');

    expect(reads('countries')).toHaveLength(0);
    expect(reads('continents')).toHaveLength(0);
    expect(reads('events')).toHaveLength(1);
    expect(reads('events')[0].calls).toContainEqual(['eq', 'country_id', 'c-pt']);
    expect(host.textContent).toContain('Encontro');
  });
});

// The legacy cover ads were removed (the owner, 2026-10-17): no slides of ads on a profile's cover
// nor on a group's banner, so neither screen reads `advertisements` at all.
describe('no ads on a cover', () => {
  it('your own profile, with a place an ad could target, reads no advertisements', async () => {
    auth.profile = { ...auth.profile, country: 'portugal', continent: 'Europa' };
    await open('/profile');

    expect(reads('advertisements')).toHaveLength(0);
    expect(host.textContent).toContain('Encontro');
  });

  it('the group page, the specialist page and the profile page have no advertisements read', () => {
    for (const file of ['src/pages/ChatGroupPage.tsx', 'src/components/BusinessPage.tsx', 'src/pages/ProfilePage.tsx']) {
      const source = readSource(file);
      expect(source, file).not.toContain("from('advertisements')");
      expect(source, file).not.toContain('lib/shortsAds');
    }
  });
});
