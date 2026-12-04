// @vitest-environment jsdom
/**
 * What opening a profile costs the database, counted on the real page.
 *
 * ProfilePage runs as the router mounts it; only the network is fake. Every PostgREST read and
 * every RPC is recorded, and a read of a table the page is not expected to touch comes back as an
 * error (and is still counted). The geography reference, the Worker's profile view and the public
 * specialist profile are answered by a fake `fetch`: they are Worker routes, not direct database
 * requests, so they are not counted.
 *
 * Your own profile is the row the session already holds, so it is never read again; the posts
 * grid carries its own count; reposts, the three sidebar cards and the attendance read wait for
 * what draws them (or are gone); and a profile hidden by a block never has its groups asked for.
 * A session with no row yet asks for it once, under the skeleton — never "not found"; someone
 * else's reposts come with the Worker's view the grid already got; and in a brownout the side
 * reads are asked once.
 *
 * One person, one profile (the owner, 2026-10-22): a specialist's page is their profile's
 * professional extension. Your own page is read once (the Hub's read); someone else's rides on
 * the Worker's view, or is one direct read of the listed page; its tabs ask for nothing until
 * opened; a visitor with no session gets a listed specialist in ONE public request and no
 * database read at all — and the Join screen for anyone else.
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
  rpcArgs: [] as Array<{ name: string; args?: Record<string, unknown> }>,
  /** What get_profile_by_id answers for OTHER: null is a block in either direction (or deleted). */
  otherProfile: null as Record<string, unknown> | null,
  /** The pages, by owner: a business_profiles read answers the one its `owner_id` filter names. */
  businesses: {} as Record<string, Record<string, unknown>>,
  /** The newest pending-or-rejected activation request. */
  activation: null as Record<string, unknown> | null,
  /** What /api/public/specialist answers; null is a 404 (not a listed specialist). */
  publicSpecialist: null as Record<string, unknown> | null,
  /** Tables whose reads time out, as Postgres answers under load (an unrecognised error, so retried). */
  failing: new Set<string>(),
}));

/**
 * The session's own row, as profiles_private hands it over: with the columns the page must not hold.
 *
 * `missing` with `loading` false is an account read that failed, or that the 8 s failsafe gave up
 * on: the session holds no row. `refreshProfile` is the page asking for it again, and `set` is
 * AuthContext's state changing — whoever reads it renders again. `signedOut` is a visitor with no
 * session at all.
 */
const auth = vi.hoisted(() => ({
  loading: false,
  missing: false,
  signedOut: false,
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
    avatar_url: 'https://cdn.example.test/me.jpg',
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
      case 'reviews':
        return { data: [], error: null };
      case 'business_profiles': {
        const owner = read.calls.find(([method, column]) => method === 'eq' && column === 'owner_id')?.[2];
        return { data: (typeof owner === 'string' && net.businesses[owner]) || null, error: null };
      }
      case 'activation_requests': return { data: net.activation, error: null };
      case 'interactive_menus': return { data: null, error: null };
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
        getSession: async () => ({ data: { session: auth.signedOut ? null : { access_token: 'token', user: { id: 'aaaaaaaa-0000-4000-8000-000000000001' } } } }),
      },
      rpc: (name: string, args?: Record<string, unknown>) => {
        net.rpc.push(name);
        net.rpcArgs.push({ name, args });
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
      if (auth.signedOut) {
        return { session: null, user: null, profile: null, loading: false, refreshProfile: auth.refreshProfile };
      }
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
vi.mock('../lib/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => key, translateValue: (value: unknown) => String(value ?? ''), language: 'pt', setLanguage: vi.fn() }),
}));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: vi.fn() }) }));
vi.mock('../lib/recommendations/signals', () => ({ recordRecEvent: vi.fn(), recordImpressions: vi.fn() }));

import { ProfilePage } from './ProfilePage';
import { BookingProvider } from '../lib/BookingContext';
import { clearRouteState } from '../lib/routeState';
import { smartQueryRetry } from '../lib/queryRetry';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** The geography reference, as the Worker's public route serves it. */
const GEO = {
  continents: [{ id: '1', name: 'Europa' }],
  countries: [{ id: 'c-pt', name: 'Portugal', continent_id: '1' }, { id: 'c-ao', name: 'Angola', continent_id: '2' }],
};

/** OTHER's listed page, as every read of a specialist shares it (SPECIALIST_SUMMARY_COLUMNS). */
const OTHER_PAGE = {
  id: 'biz-2', owner_id: OTHER, public_id: 'EDX-2', status: 'active', categories: ['lawyer'], category: null,
  address: 'Lisboa', email: 'pro@example.test', phone: '+351 900 000 000', continent_id: '1', country_id: 'c-pt',
  is_verified: true, admin_message: null, deactivated_until: null,
};

/** The same page in the Worker's view: no moderation columns, the stats computed. */
const OTHER_PAGE_VIEW = {
  id: 'biz-2', owner_id: OTHER, public_id: 'EDX-2', status: 'active', categories: ['lawyer'], category: null,
  address: 'Lisboa', email: 'pro@example.test', phone: '+351 900 000 000', continent_id: '1', country_id: 'c-pt',
  is_verified: true, has_menu: true, rating: 4.5, reviews: 2,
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

/** The business_profiles reads that name this owner. */
function pageReads(ownerId: string): Read[] {
  return reads('business_profiles').filter((read) => read.calls.some(([method, column, value]) => method === 'eq' && column === 'owner_id' && value === ownerId));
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
      <BookingProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/profile/:id" element={<ProfilePage />} />
            <Route path="/auth" element={<p>auth-screen</p>} />
          </Routes>
        </MemoryRouter>
      </BookingProvider>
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

/** How many times the page asked the public specialist route. */
function publicRequests(): number {
  const answer = globalThis.fetch as ReturnType<typeof vi.fn>;
  return answer.mock.calls.filter(([input]) => String(input).startsWith('/api/public/specialist')).length;
}

/** Every tab a profile can have, by the label each draws (the test's t() answers the key), in order. */
const TAB_LABELS = ['posts', 'about', 'reposts', 'journey', 'services', 'shorts', 'reviewsLabel', 'menu'];

/** Opens or closes the header's "…" menu. */
async function toggleOptions() {
  await act(async () => { host.querySelector<HTMLButtonElement>('.contact-profile-toolbar [aria-expanded]')!.click(); });
}

/** Every entry of the "…" menu, by its label. */
async function optionLabels(): Promise<string[]> {
  await toggleOptions();
  const entries = [...host.querySelectorAll<HTMLButtonElement>('.contact-profile-options-panel > button')].map((entry) => entry.textContent?.trim() ?? '');
  await toggleOptions();
  return entries;
}

/** The tabs the "…" menu offers (the row holds five circles at most; the rest are there). */
async function menuTabIds(): Promise<string[]> {
  return (await optionLabels()).filter((entry) => TAB_LABELS.includes(entry));
}

/** Opens a tab from its circle, or from the "…" menu when it has none. */
async function openTab(label: string) {
  const circle = host.querySelector<HTMLButtonElement>(`nav button[aria-label="${label}"]`);
  if (circle) {
    await act(async () => { circle.click(); });
  } else {
    await toggleOptions();
    const entry = [...host.querySelectorAll<HTMLButtonElement>('.contact-profile-options-panel > button')].find((item) => item.textContent?.trim() === label);
    await act(async () => { entry!.click(); });
  }
  await settle(80);
}

/** The ids of the tabs in the row of circles, in order. */
function rowTabIds(): string[] {
  return [...host.querySelectorAll<HTMLButtonElement>('nav .contact-profile-tab')].map((tab) => tab.getAttribute('aria-label') ?? '');
}

/** Every tab the profile offers — its circles and the "…" menu's — in the tabs' own order. */
async function tabIds(): Promise<string[]> {
  const offered = [...rowTabIds(), ...await menuTabIds()];
  expect(host.querySelectorAll('nav.contact-profile-tabs > div > *').length).toBeLessThanOrEqual(5);
  return TAB_LABELS.filter((label) => offered.includes(label));
}

beforeEach(() => {
  net.reads = [];
  net.rpc = [];
  net.rpcArgs = [];
  net.otherProfile = null;
  net.businesses = {};
  net.activation = null;
  net.publicSpecialist = null;
  net.failing = new Set();
  auth.profile = { ...auth.profile, community_visas: 0, country: null, continent: null };
  auth.loading = false;
  auth.missing = false;
  auth.signedOut = false;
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
      if (url.startsWith('/api/public/specialist')) {
        return net.publicSpecialist
          ? { ok: true, status: 200, json: async () => net.publicSpecialist }
          : { ok: false, status: 404, json: async () => null };
      }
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
    for (const table of ['reposts', 'event_participants', 'activation_requests', 'market_items', 'bookings', 'group_members', 'community_groups', 'reviews', 'interactive_menus']) {
      expect(reads(table), table).toHaveLength(0);
    }
    // Your own page, once — the Hub's read, one cache entry for the whole session — and nothing
    // of a specialist on a profile that has no page: the four tabs, no Hub, "Tornar-me especialista".
    expect(pageReads(VIEWER)).toHaveLength(1);
    expect(await tabIds()).toEqual(['posts', 'about', 'reposts', 'journey']);
    expect(await optionLabels()).not.toContain('hubOpenHub');
  });

  it('holds none of the session row\'s private columns', async () => {
    await open('/profile');

    // profileDisplayName prefers username over full_name when the handle is not email-like.
    expect(host.textContent).toContain('me');
    const cached = JSON.stringify(client.getQueryCache().getAll().map((query) => query.state.data));
    expect(cached).not.toContain('private-address@example.test');
    expect(cached).not.toContain('private moderation note');
  });

  it('opening "Sobre" asks for each sidebar card once: groups (one embedded request), market; the bookings card only links', async () => {
    await open('/profile');
    await openTab('about');

    expect(reads('group_members')).toHaveLength(1);
    expect(reads('group_members')[0].select).toContain('group:community_groups!group_members_group_id_fkey!inner(');
    expect(reads('community_groups')).toHaveLength(0);
    expect(reads('market_items')).toHaveLength(1);
    // The bookings live on /reservations: the card is a link there and asks for nothing.
    expect(reads('bookings')).toHaveLength(0);
    expect(net.rpc).not.toContain('booking_list');
    expect(host.querySelector('a[href="/reservations"]')).not.toBeNull();
    expect(host.textContent).toContain('Group One');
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

  // A specialist is never anonymous (the owner, 2026-10-22): without a name or a photo the call
  // to action is to complete the profile, not to register.
  it('without a photo, the call to action is to complete the profile first', async () => {
    auth.profile = { ...auth.profile, avatar_url: null };
    await open('/profile');
    await openTab('about');
    await until(() => host.textContent!.includes('completeYourProfile'));

    expect(host.textContent).toContain('completeYourProfile');
    expect(host.textContent).toContain('completeProfileToBecomeSpecialist');
    expect(host.textContent).not.toContain('becomeSpecialist');
  });
});

describe('your own specialist page', () => {
  it('is read once, draws the eight tabs and the Hub, and its tabs ask for nothing until opened', async () => {
    net.businesses[VIEWER] = { id: 'biz-1', public_id: 'EDX-1', status: 'active', owner_id: VIEWER, categories: ['lawyer'], category: null, address: null, email: null, phone: null, continent_id: null, country_id: null, is_verified: false, admin_message: null, deactivated_until: null, name: 'Member Me', business_name: 'Member Me', logo_url: null };
    await open('/profile');

    expect(pageReads(VIEWER)).toHaveLength(1);
    expect(reads('activation_requests')).toHaveLength(0);
    expect(await tabIds()).toEqual(['posts', 'about', 'reposts', 'journey', 'services', 'shorts', 'reviewsLabel', 'menu']);
    expect(await optionLabels()).toContain('hubOpenHub');
    for (const table of ['reviews', 'interactive_menus', 'menu_services', 'services']) {
      expect(reads(table), table).toHaveLength(0);
    }

    // Each tab's content is drawn once the previous tab's exit animation has let it go.
    await openTab('reviewsLabel');
    // One read of the tab, through the reviews RPC; the browser never reads the table.
    const reviewReads = () => net.rpcArgs.filter((call) => call.name === 'specialist_reviews');
    await until(() => reviewReads().length > 0);
    expect(reviewReads()).toHaveLength(1);
    expect(reviewReads()[0].args).toMatchObject({ p_business_id: 'biz-1' });
    expect(reads('reviews')).toHaveLength(0);

    await openTab('menu');
    await until(() => host.textContent!.includes('noMenuAvailable'));
    // The owner's menu tab offers the Hub when there is no menu yet; one read of the menu.
    expect(reads('interactive_menus')).toHaveLength(1);
    expect(reviewReads()).toHaveLength(1);
  });

  it('a pending page shows its notice to the owner and reads the reactivation request once', async () => {
    net.businesses[VIEWER] = { id: 'biz-1', public_id: 'EDX-1', status: 'pending', owner_id: VIEWER, categories: ['lawyer'], category: null, address: null, email: null, phone: null, continent_id: null, country_id: null, is_verified: false, admin_message: null, deactivated_until: null, name: 'Member Me', business_name: 'Member Me', logo_url: null };
    await open('/profile');

    expect(host.textContent).toContain('specialistPendingNotice');
    // Not listed: a visitor's tabs stay the four, the Hub is there for the owner.
    expect(await tabIds()).toEqual(['posts', 'about', 'reposts', 'journey']);
    expect(await optionLabels()).toContain('hubOpenHub');
    expect(reads('activation_requests')).toHaveLength(1);
    expect(reads('activation_requests')[0].select).toBe('status');
  });

  it('a refused reactivation is shown, red, with the way to support', async () => {
    net.businesses[VIEWER] = { id: 'biz-1', public_id: 'EDX-1', status: 'deactivated', owner_id: VIEWER, categories: [], category: null, address: null, email: null, phone: null, continent_id: null, country_id: null, is_verified: false, admin_message: null, deactivated_until: '2099-01-01T00:00:00Z', name: 'Member Me', business_name: 'Member Me', logo_url: null };
    net.activation = { status: 'rejected' };
    await open('/profile');

    expect(reads('activation_requests')).toHaveLength(1);
    expect(host.textContent).toContain('specialistDeactivatedNotice');
    expect(host.textContent).toContain('activationRejected');
    expect(host.querySelector('[role="alert"] .text-error')).not.toBeNull();
    expect(host.textContent).toContain('contactSupport');
    // The Hub, in the "…" menu, is dimmed while the page is deactivated.
    await toggleOptions();
    const hub = [...host.querySelectorAll<HTMLButtonElement>('.contact-profile-options-panel > button')].find((entry) => entry.textContent?.trim() === 'hubOpenHub');
    expect(hub?.disabled).toBe(true);
    await toggleOptions();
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

  it('a member\'s profile is read as a page once, by its owner and listed, and draws no specialist', async () => {
    setDesktop(true);
    net.otherProfile = { id: OTHER, full_name: 'Someone Else', created_at: '2026-01-01T00:00:00Z', community_visas: 0 };
    await open(`/profile/${OTHER}`);

    const [read] = pageReads(OTHER);
    expect(pageReads(OTHER)).toHaveLength(1);
    expect(read.select).toBe('id, owner_id, public_id, status, categories, category, address, email, phone, continent_id, country_id, is_verified, admin_message, deactivated_until');
    expect(read.calls).toContainEqual(['eq', 'status', 'active']);
    expect(read.single).toBe(true);
    // A computer shows "Sobre" in the sidebar: neither a circle nor a menu entry there.
    expect(await tabIds()).toEqual(['posts', 'reposts', 'journey']);
    expect(host.querySelector('button[title="bookNow"]')).toBeNull();
  });
});

describe('someone else\'s specialist profile, signed in', () => {
  it('with the view down: the listed page is one direct read, and the specialist tabs and actions are drawn', async () => {
    net.otherProfile = { id: OTHER, full_name: 'Someone Else', created_at: '2026-01-01T00:00:00Z', community_visas: 0 };
    net.businesses[OTHER] = OTHER_PAGE;
    await open(`/profile/${OTHER}`);

    expect(pageReads(OTHER)).toHaveLength(1);
    expect(await tabIds()).toEqual(['posts', 'about', 'reposts', 'journey', 'services', 'shorts', 'reviewsLabel']);
    expect(host.querySelector('button[title="bookNow"]')).not.toBeNull();
    expect(host.querySelector('button[title="message"]')).not.toBeNull();
    // The first category under the name; the professional contacts in "Sobre" for a member.
    expect(host.querySelector('.contact-profile-subtitle')?.textContent).toBe('lawyer');
    await openTab('about');
    await until(() => host.textContent!.includes('pro@example.test'));
    expect(host.textContent).toContain('+351 900 000 000');
    for (const table of ['reviews', 'interactive_menus', 'services']) {
      expect(reads(table), table).toHaveLength(0);
    }
  });

  it('with the view answering: the page rides on it — no direct read — with its menu tab and rating', async () => {
    const viewRequests = viewAnswers({
      profile: { id: OTHER, full_name: 'Someone Else', created_at: '2026-01-01T00:00:00Z', community_visas: 0 },
      posts: [],
      postsCount: 0,
      reposts: [],
      journeys: [],
      businessProfile: OTHER_PAGE_VIEW,
    });
    await mount(`/profile/${OTHER}`);
    await until(() => host.textContent!.includes('Someone Else'));
    await settle(80);

    expect(viewRequests()).toBeGreaterThan(0);
    expect(pageReads(OTHER)).toHaveLength(0);
    expect(net.rpc).not.toContain('get_profile_by_id');
    expect(await tabIds()).toEqual(['posts', 'about', 'reposts', 'journey', 'services', 'shorts', 'reviewsLabel', 'menu']);
    expect(host.querySelector('.contact-profile-toolbar-metrics')?.textContent).toContain('4.5');
  });

  it('a ?tab= deep link opens that tab and leaves the address clean', async () => {
    net.otherProfile = { id: OTHER, full_name: 'Someone Else', created_at: '2026-01-01T00:00:00Z', community_visas: 0 };
    net.businesses[OTHER] = OTHER_PAGE;
    await mount(`/profile/${OTHER}?tab=services`);
    await until(() => host.querySelector('nav button[aria-label="services"][aria-current="page"]') !== null);
    await settle(80);

    expect(host.querySelector('nav button[aria-label="posts"][aria-current="page"]')).toBeNull();
    // The services tab reads through the booking menu RPC, for a member, once it is open.
    expect(net.rpc.filter((name) => name === 'booking_menu').length).toBeLessThanOrEqual(1);
  });
});

describe('a visitor with no session', () => {
  it('a listed specialist: ONE public request, no database read, the header and "Sobre" from the envelope, the tabs asking to sign in', async () => {
    auth.signedOut = true;
    net.publicSpecialist = {
      profile: { id: OTHER, full_name: 'Someone Else', avatar_url: null, poster_url: null, poster_background_id: null, bio: 'Hello', profession: null, country: 'Portugal', current_city: 'Lisboa', created_at: '2026-01-01T00:00:00Z', companions_count: 7 },
      specialist: { id: 'biz-2', owner_id: OTHER, public_id: 'EDX-2', status: 'active', categories: ['lawyer'], category: null, address: 'Lisboa', continent_id: '1', country_id: 'c-pt', is_verified: true, has_menu: false, rating: 4.5, reviews: 2 },
    };
    await mount(`/profile/${OTHER}`);
    await until(() => host.textContent!.includes('Someone Else'));
    await settle(80);

    expect(publicRequests()).toBe(1);
    expect(net.reads).toHaveLength(0);
    expect(net.rpc).toHaveLength(0);
    expect(host.querySelector('.contact-profile-subtitle')?.textContent).toBe('lawyer');
    expect(host.querySelector('.contact-profile-toolbar-metrics')?.textContent).toContain('7');
    expect(await tabIds()).toEqual(['posts', 'about', 'reposts', 'journey', 'services', 'shorts', 'reviewsLabel']);
    // The posts tab, and every other, asks to sign in instead of reading.
    expect(host.textContent).toContain('signInToSeeProfileContent');
    await openTab('about');
    await until(() => host.textContent!.includes('Hello'));
    expect(host.textContent).not.toContain('pro@example.test');
    await openTab('services');
    await until(() => host.textContent!.includes('signInToSeeServices'));
    expect(net.reads).toHaveLength(0);
    expect(net.rpc).toHaveLength(0);
  });

  it('any other profile: the Join screen, with no database call', async () => {
    auth.signedOut = true;
    net.publicSpecialist = null;
    await mount(`/profile/${OTHER}`);
    await until(() => host.textContent!.includes('auth-screen'));

    expect(publicRequests()).toBe(1);
    expect(net.reads).toHaveLength(0);
    expect(net.rpc).toHaveLength(0);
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
    await until(() => host.textContent!.includes('me') && !host.textContent!.includes('profileNotFound'));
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
    await until(() => host.textContent!.includes('me') && !host.textContent!.includes('profileNotFound'));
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
});
