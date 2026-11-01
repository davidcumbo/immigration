// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  failing: false,
  profile: { id: 'u1', role: 'user', platform_role: 'member' } as { id: string; role: string; platform_role: string },
}));

vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ profile: mocks.profile, session: null }) }));
vi.mock('../lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        order: () => Promise.resolve(mocks.failing ? { data: null, error: new Error('boom') } : { data: mocks.rows, error: null }),
      }),
    }),
  },
}));
vi.mock('../components/Avatar', () => ({ Avatar: () => <span /> }));

import { EventsPage } from './EventsPage';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const day = (offset: number) => new Date(Date.now() + offset * 86400e3).toISOString().slice(0, 10);
const event = (id: string, title: string, offset: number, extra: Record<string, unknown> = {}) => ({
  id, organizer_id: 'u1', title, category: 'workshop', description: null, city: 'Lisboa', event_date: day(offset), start_time: '18:00:00',
  end_time: null, max_participants: 60, participant_count: 42, countries: { name: 'Portugal' }, ...extra,
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  mocks.failing = false;
  mocks.rows = [event('a', 'Encontro', 4), event('b', 'Caminhada', -6), event('c', 'Jantar', 9)];
  mocks.profile = { id: 'u1', role: 'user', platform_role: 'member' };
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const open = async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(<QueryClientProvider client={client}><MemoryRouter><EventsPage /></MemoryRouter></QueryClientProvider>);
  });
  // The rows arrive on the next turns of the loop: wait for the skeleton to go.
  await act(async () => { await vi.waitFor(() => expect(host.querySelector('[aria-busy="true"]')).toBeNull()); });
};
const groups = () => Array.from(host.querySelectorAll('section')).filter((s) => s.querySelector('h2.ui-list-heading'));

describe('the list of events, laid out as Settings is', () => {
  it('has a group of rows for what is coming and one for what is done, each row opening the event', async () => {
    await open();
    expect(groups().map((g) => g.querySelector('h2')!.textContent)).toEqual(['upcomingEvents', 'completedEvents']);
    const upcoming = Array.from(groups()[0].querySelectorAll('a.ui-list-row'));
    expect(upcoming.map((r) => r.querySelector('.ui-list-title')!.textContent)).toEqual(['Encontro', 'Jantar']);
    expect(upcoming[0].getAttribute('href')).toBe('/eventos/a');
    expect(upcoming[0].querySelector('.ui-list-chevron')).not.toBeNull();
    expect(upcoming[0].textContent).toContain('42/60');
    expect(groups()[1].querySelectorAll('a.ui-list-row')).toHaveLength(1);
    expect(host.querySelector('.ui-card .ui-card')).toBeNull();
  });

  it('shows no group that has nothing in it', async () => {
    mocks.rows = [event('a', 'Encontro', 4)];
    await open();
    expect(groups().map((g) => g.querySelector('h2')!.textContent)).toEqual(['upcomingEvents']);
  });

  it('offers creating an event only to who may, as the first row', async () => {
    await open();
    expect(host.querySelector('a[href="/eventos/criar"]')).toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    mocks.profile = { id: 'u1', role: 'user', platform_role: 'leader' };
    await open();
    const create = host.querySelector('a.ui-list-row[href="/eventos/criar"]')!;
    expect(create.textContent).toBe('createEvent');
    expect(host.querySelector('.ui-list-page')!.firstElementChild!.contains(create)).toBe(true);
  });

  it('says nothing matched, with a way to create one for a leader', async () => {
    mocks.rows = [];
    mocks.profile = { id: 'u1', role: 'user', platform_role: 'leader' };
    await open();
    expect(groups()).toHaveLength(0);
    expect(host.querySelector('.ui-card.ui-empty')!.textContent).toContain('noResultsForFilter');
    expect(host.querySelector('.ui-empty-action a.ui-pill--primary')!.getAttribute('href')).toBe('/eventos/criar');
  });

  it('says it could not load, in red, instead of an empty list', async () => {
    mocks.failing = true;
    await open();
    expect(host.querySelector('.ui-empty-title .text-error')!.textContent).toBe('cmGenericError');
  });
});
