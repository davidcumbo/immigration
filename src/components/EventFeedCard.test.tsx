// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../lib/LanguageContext', () => ({
  useLanguage: () => ({
    t: (key: string) => ({
      events: 'Eventos',
      viewAllPlural: 'Ver Todos',
      seeAll: 'Ver tudo',
      eventFeedLabel: 'Evento',
      eventFeedGoing: '{n} a ir',
      eventFeedBeFirst: 'Seja o primeiro',
      eventFeedBeThere: 'Eu vou',
      eventFeedToday: 'Hoje',
      eventFeedTomorrow: 'Amanhã',
      eventFeedInDays: 'Em {n}d',
      eventFeedPast: 'Já passou',
      share: 'Partilhar',
      comments: 'Comentários',
      participate: 'Participar',
    }[key] ?? key),
    language: 'pt',
  }),
}));
vi.mock('./ui/PlatformMotion', () => ({ usePlatformReducedMotion: () => true }));
vi.mock('../lib/shareSheet', () => ({ shareSheet: vi.fn(async () => 'unavailable') }));
vi.mock('../lib/eventFeedOrder', () => ({
  orderEventFeedCards: (events: unknown[]) => events,
}));

import { EventFeedCard } from './EventFeedCard';

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } },
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const event = (extra: Record<string, unknown> = {}) => ({
  id: 'e1',
  type: 'event',
  title: 'Café com Rebecca',
  description: 'Encontro para falar de vistos.',
  category: 'networking',
  city: 'Lisboa',
  country_name: 'Portugal',
  event_date: '2099-11-12',
  start_time: '10:00',
  participant_count: 9,
  participant_avatars: ['/a.webp', '/b.webp', '/c.webp'],
  timestamp: new Date().toISOString(),
  ...extra,
});

const render = (events: unknown[]) => act(() => root.render(
  <MemoryRouter><EventFeedCard events={events as never} session={null} /></MemoryRouter>,
));

describe('the event card in the feed', () => {
  it('uses the Visitas-style photo shell with date and action divisions over the image', () => {
    render([event()]);
    expect(host.querySelector('.event-feed-title')?.textContent).toBe('Eventos');
    const seeAll = host.querySelector('[data-testid="event-feed-see-all"]');
    expect(seeAll?.textContent).toBe('Ver Todos');
    expect(seeAll?.getAttribute('href')).toBe('/eventos');
    expect(host.querySelector('.event-feed-card')).not.toBeNull();
    expect(host.querySelector('.event-feed-media')).not.toBeNull();
    expect(host.querySelector('.event-feed-date-rail')).not.toBeNull();
    expect(host.querySelector('.event-feed-day')?.textContent).toBe('12');
    expect(host.querySelector('.event-feed-name')?.textContent).toBe('Café com Rebecca');
    expect(host.querySelector('.event-feed-actions')?.querySelectorAll('.event-feed-action')).toHaveLength(3);
    expect(host.querySelector('.event-feed-action span')?.textContent).toBe('Eu vou');
    const create = host.querySelector('[data-testid="events-meetup-create-card"]');
    expect(create?.getAttribute('href')).toBe('/eventos/criar');
    expect(host.querySelector('.event-feed-rail')?.lastElementChild).toBe(create);
  });

  it('shows participant social proof from count and optional faces', () => {
    render([event()]);
    expect(host.querySelectorAll('.event-feed-proof-face')).toHaveLength(3);
    expect(host.querySelector('.event-feed-proof-more')?.textContent).toBe('+6');
    expect(host.querySelector('.event-feed-proof-label')?.textContent).toBe('9 a ir');
    render([event({ participant_count: 0, participant_avatars: [] })]);
    expect(host.querySelector('.event-feed-proof-label')?.textContent).toBe('Seja o primeiro');
    expect(host.querySelector('.event-feed-proof-face')).toBeNull();
  });

  it('can drop the feed header for the Events page Em breve rail', () => {
    act(() => root.render(
      <MemoryRouter>
        <EventFeedCard
          events={[event()] as never}
          session={null}
          hideHeader
          railTestId="events-happening-rail"
          createGuide="events-create-rail"
        />
      </MemoryRouter>,
    ));
    expect(host.querySelector('.event-feed-header')).toBeNull();
    expect(host.querySelector('[data-testid="events-happening-rail"] .event-feed-card')).not.toBeNull();
    expect(host.querySelector('[data-testid="events-meetup-create-card"]')?.getAttribute('data-guide')).toBe('events-create-rail');
  });

  it('keeps the photo-card CSS next to the Visitas rail pattern', () => {
    const css = readFileSync(resolve(__dirname, './eventFeed.css'), 'utf8');
    expect(css).toContain('.event-feed-card');
    expect(css).toContain('aspect-ratio: 4 / 3');
    expect(css).toContain('.event-feed-date-rail');
    expect(css).toContain('.event-feed-actions');
    expect(css).toContain('grid-template-columns');
    expect(css).toContain('.event-feed-header');
    expect(css).toContain('.event-feed-see-all');
  });
});
