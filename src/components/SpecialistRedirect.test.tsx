// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Every legacy specialist link — search results, notifications, e-mails, old shares — goes through
 * this one redirect. The public envelope is the first answer; the database is read only for a
 * signed-in person whose page is not listed (its owner, or staff), and an address nobody may open
 * ends on "not found". The database client and the public fetch are recorders.
 */
const db = vi.hoisted(() => ({
  calls: [] as Array<{ table: string; method: string; args: unknown[] }>,
  row: null as null | { owner_id: string },
}));
vi.mock('../lib/supabase', () => {
  const builder = (table: string) => {
    const query: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'maybeSingle']) {
      query[method] = (...args: unknown[]) => { db.calls.push({ table, method, args }); return query; };
    }
    query.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: db.row, error: null }).then(resolve);
    return query;
  };
  return { supabase: { from: (table: string) => builder(table) } };
});
const auth = vi.hoisted(() => ({ session: null as null | { user: { id: string } } }));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ session: auth.session }) }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key }) }));
vi.mock('./ui/RouteShell', () => ({ ProfileRouteSkeleton: () => React.createElement('div', { 'data-testid': 'skeleton' }) }));

import { SpecialistRedirect } from './SpecialistRedirect';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const PAGE = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';

const envelope = {
  profile: {
    id: OWNER, full_name: 'Ana Silva', avatar_url: '/media/avatars/a.webp', poster_url: null, poster_background_id: null,
    bio: null, profession: null, country: null, current_city: null, created_at: '2026-03-25T08:39:39+00:00', companions_count: 3,
  },
  specialist: {
    id: PAGE, owner_id: OWNER, public_id: 'ana', status: 'active', categories: ['lawyer'], category: null, address: null,
    continent_id: null, country_id: null, is_verified: false, has_menu: false, rating: null, reviews: 0,
  },
};

let host: HTMLDivElement;
let root: Root;
let where: string[];

function Where() {
  const location = useLocation();
  where.push(location.pathname + location.search);
  return null;
}

async function open(path: string) {
  await act(async () => {
    root.render(React.createElement(MemoryRouter, { initialEntries: ['/feed', path], initialIndex: 1 },
      React.createElement(Routes, null,
        React.createElement(Route, { path: '/specialists/:id', element: React.createElement(SpecialistRedirect) }),
        React.createElement(Route, { path: '*', element: null })),
      React.createElement(Where)));
  });
  // The fetch, the optional read and the navigation each settle on a microtask.
  for (let i = 0; i < 5; i += 1) await act(async () => { await Promise.resolve(); });
}

function publicAnswer(status: number, body: unknown) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  db.calls = [];
  db.row = null;
  auth.session = null;
  where = [];
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('the old /specialists/<page> address', () => {
  it('opens the owner’s profile with ?tab=services kept, without reading the database', async () => {
    const fetchMock = publicAnswer(200, envelope);
    await open(`/specialists/${PAGE}?tab=services`);
    expect(fetchMock).toHaveBeenCalledWith(`/api/public/specialist?id=${PAGE}&v=2`);
    expect(where.at(-1)).toBe(`/profile/${OWNER}?tab=services`);
    expect(db.calls).toEqual([]);
  });

  it('opens an unlisted page for its owner through one direct read', async () => {
    publicAnswer(404, { error: 'Not found.' });
    auth.session = { user: { id: OWNER } };
    db.row = { owner_id: OWNER };
    await open(`/specialists/${PAGE}`);
    expect(db.calls.map((call) => `${call.table}.${call.method}`)).toEqual([
      'business_profiles.select', 'business_profiles.eq', 'business_profiles.maybeSingle',
    ]);
    expect(db.calls[0].args).toEqual(['owner_id']);
    expect(db.calls[1].args).toEqual(['id', PAGE]);
    expect(where.at(-1)).toBe(`/profile/${OWNER}`);
  });

  it('ends on "not found" when nobody signed in may open the page', async () => {
    publicAnswer(404, { error: 'Not found.' });
    auth.session = { user: { id: 'someone-else' } };
    await open(`/specialists/${PAGE}`);
    expect(host.textContent).toContain('profileNotFound');
    expect(where.at(-1)).toBe(`/specialists/${PAGE}`);
  });

  it('never reads the database for a visitor with no session, and never spins on an answer it cannot read', async () => {
    publicAnswer(200, { id: PAGE, business_name: 'Consultoria EDX', logo_url: '/media/x.png' });
    await open(`/specialists/${PAGE}`);
    expect(db.calls).toEqual([]);
    expect(host.textContent).toContain('profileNotFound');
    expect(host.querySelector('[data-testid="skeleton"]')).toBeNull();
  });
});
