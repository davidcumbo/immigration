// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => ({ eventFeedLabel: 'Evento' }[key] ?? key), language: 'pt' }) }));
vi.mock('./ui/PlatformMotion', () => ({ usePlatformReducedMotion: () => true }));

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
  id: 'e1', type: 'event', title: 'Bolsas em Canadá', description: 'Como candidatar-se a bolsas de estudo no Canadá: prazos, requisitos e documentos.',
  category: 'training', city: 'Cabinda', country_name: 'Portugal', event_date: '2026-10-28', start_time: '18:00', participant_count: 3, timestamp: new Date().toISOString(), ...extra,
});
const render = (events: unknown[]) => act(() => root.render(<MemoryRouter><EventFeedCard events={events as never} session={null} /></MemoryRouter>));

describe('the event card in the feed', () => {
  it('says "Evento" in bold at the top, then the title and its purpose, with no calendar icon', () => {
    render([event()]);
    expect(host.querySelector('p.font-bold')?.textContent).toBe('Evento');
    const title = host.querySelector('.ui-row-title')!;
    expect(title.textContent).toBe('Bolsas em Canadá');
    expect(title.nextElementSibling?.textContent).toBe('Como candidatar-se a bolsas de estudo no Canadá: prazos, requisitos e documentos.');
    expect(title.nextElementSibling?.className).toContain('line-clamp-3');
    expect(host.querySelector('.lucide-calendar')).toBeNull();
  });

  it('shows the whole place and the date, and nothing extra for an event with no description', () => {
    render([event({ description: '   ', city: '', country_name: 'Portugal' })]);
    const place = host.querySelector('.lucide-map-pin')!.nextElementSibling!;
    expect(place.textContent).toBe('Portugal');
    expect(place.className).not.toContain('truncate');
    expect(host.querySelector('.lucide-clock')).not.toBeNull();
    expect(host.querySelector('.ui-row-title')!.nextElementSibling?.className ?? '').not.toContain('line-clamp-3');
    render([event({ city: 'Porto' })]);
    expect(host.querySelector('.lucide-map-pin')!.nextElementSibling!.textContent).toBe('Porto, Portugal');
  });
});
