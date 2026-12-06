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
vi.mock('../lib/placeFeedCover', () => ({
  placeFeedCoverSrc: () => '/covers/places-praca-comercio-lisboa.webp',
}));
vi.mock('../components/Avatar', () => ({ Avatar: () => <span /> }));
vi.mock('../components/ui/PlatformMotion', () => ({ usePlatformReducedMotion: () => true }));
vi.mock('../lib/shareSheet', () => ({ shareSheet: vi.fn(async () => 'unavailable') }));
vi.mock('../lib/eventFeedOrder', () => ({
  orderEventFeedCards: (events: unknown[]) => events,
}));

import { EventsPage } from './EventsPage';

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } },
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
});

const day = (offset: number) => new Date(Date.now() + offset * 86400e3).toISOString().slice(0, 10);
const event = (id: string, title: string, offset: number, extra: Record<string, unknown> = {}) => ({
  id, organizer_id: 'u1', title, category: 'workshop', description: null, city: 'Lisboa', event_date: day(offset), start_time: '18:00:00',
  end_time: null, max_participants: 60, participant_count: 42, countries: { name: 'Portugal' },
  organizer: { full_name: 'Ana', avatar_url: null },
  ...extra,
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
  await act(async () => { await vi.waitFor(() => expect(host.querySelector('[aria-busy="true"]')).toBeNull()); });
};

describe('Events page meetup photo cards', () => {
  it('shows Em breve rail in the feed event-card design, Upcoming stack below', async () => {
    await open();
    const rail = host.querySelector('[data-testid="events-happening-rail"]')!;
    expect(rail.className).toContain('event-feed-rail');
    const cards = Array.from(rail.querySelectorAll('.event-feed-card'));
    expect(cards.map((r) => r.getAttribute('data-event-card'))).toEqual(['a', 'c']);
    expect(cards[0].textContent).toContain('Encontro');
    expect(cards[0].textContent).toMatch(/eventFeedGoing|42/);
    expect(cards[0].querySelector('img.event-feed-media')).not.toBeNull();
    expect(cards[0].querySelector('.event-feed-date-rail')).not.toBeNull();
    expect(cards[0].querySelector('.event-feed-actions')).not.toBeNull();
    expect(host.querySelector('.event-feed-header')).toBeNull();
    const createCard = rail.querySelector('[data-testid="events-meetup-create-card"]')!;
    expect(createCard.getAttribute('href')).toBe('/eventos/criar');
    expect(createCard.textContent).toContain('eventsCreateOwnTitle');
    expect(rail.lastElementChild).toBe(createCard);
    const upcomingStack = host.querySelector('[data-testid="events-upcoming-stack"]')!;
    expect(upcomingStack.className).toContain('events-meetup-stack');
    expect(Array.from(upcomingStack.querySelectorAll('[data-testid="events-meetup-card"]')).map((r) => r.getAttribute('href'))).toEqual(['/eventos/a', '/eventos/c']);
    expect(upcomingStack.querySelectorAll('.events-meetup-card--wide').length).toBe(2);
    expect(upcomingStack.querySelector('[data-testid="events-upcoming-create-cta"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="events-completed-stack"] [data-testid="events-meetup-card"]')!.getAttribute('href')).toBe('/eventos/b');
    expect(host.querySelector('a.ui-list-row')).toBeNull();
  });

  it('lays upcoming and completed meetups in a shorter two-column grid', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const css = readFileSync(join(process.cwd(), 'src/components/eventsMeetup.css'), 'utf8');
    expect(css).toMatch(/\.events-meetup-stack \{[\s\S]*grid-template-columns:\s*repeat\(2,/);
    expect(css).toMatch(/\.events-meetup-card--wide \.events-meetup-media-wrap \{[\s\S]*aspect-ratio:\s*5 \/ 3/);
    expect(css).toMatch(/\.events-meetup-host-cta \{[\s\S]*grid-column:\s*1 \/ -1/);
  });

  it('keeps Upcoming events below even when only one meetup exists', async () => {
    mocks.rows = [event('a', 'Encontro', 4)];
    await open();
    expect(host.querySelector('[data-testid="events-happening-rail"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="events-upcoming-stack"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="events-completed-stack"]')).toBeNull();
  });

  it('always ends the rail with Create your own meetup; leaders also get the header pill', async () => {
    await open();
    expect(host.querySelector('a.events-meetup-create')).toBeNull();
    expect(host.querySelector('[data-testid="events-meetup-create-card"]')!.getAttribute('href')).toBe('/eventos/criar');
    act(() => root.unmount());
    root = createRoot(host);
    mocks.profile = { id: 'u1', role: 'user', platform_role: 'leader' };
    await open();
    const create = host.querySelector('a.events-meetup-create[href="/eventos/criar"]')!;
    expect(create.textContent).toContain('createEvent');
    expect(host.querySelector('[data-testid="events-meetup-create-card"]')).not.toBeNull();
  });

  it('says nothing matched, with a way to create one for a leader', async () => {
    mocks.rows = [];
    mocks.profile = { id: 'u1', role: 'user', platform_role: 'leader' };
    await open();
    expect(host.querySelector('[data-testid="events-happening-rail"]')).toBeNull();
    expect(host.querySelector('.ui-card.ui-empty')!.textContent).toContain('noResultsForFilter');
    expect(host.querySelector('.ui-empty-action a.ui-pill--primary')!.getAttribute('href')).toBe('/eventos/criar');
  });

  it('says it could not load, in red, instead of an empty list', async () => {
    mocks.failing = true;
    await open();
    expect(host.querySelector('.ui-empty-title .text-error')!.textContent).toBe('cmGenericError');
  });
});
