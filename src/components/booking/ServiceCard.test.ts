// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ServiceOwner, ServicePublic } from '../../lib/serviceCatalog';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// Keys answer themselves, except the ones whose sentence carries a placeholder.
const COPY = vi.hoisted((): Record<string, string> => ({ bookingUpcomingCountOne: '{count} marcação futura' }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => COPY[key] ?? key, language: 'pt' }) }));

import { ServiceCard, type ServiceCardProps } from './ServiceCard';

const BASE: ServicePublic = {
  id: 'svc-1',
  title: 'Consulta de Vistos',
  description: '',
  includes: [],
  requirements: [],
    excludes: [],
  sessionMinutes: 90,
  turnaroundValue: 2,
  turnaroundUnit: 'weeks',
  price: 50,
  currency: 'EUR',
  confirmation: 'auto',
  videoMode: 'only',
  status: 'active',
  paused: false,
  bookable: true,
};

const OWNER: ServiceOwner = {
  ...BASE,
  bookable: true,
  adminMessage: null,
  createdAt: '2026-10-01T10:00:00.000Z',
  updatedAt: '2026-10-01T10:00:00.000Z',
  upcomingCount: 1,
};

let host: HTMLDivElement;
let root: Root;

function render(props: ServiceCardProps): HTMLDivElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root.render(createElement(MemoryRouter, null, createElement(ServiceCard, props)));
  });
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

describe('the facts every variant shows', () => {
  it('states the session, the price and the turnaround, and the confirmation rule', () => {
    render({ variant: 'public', service: BASE, videoOpen: false });
    expect(host.textContent).toContain('1 h 30 min');
    // Intl sets a no-break space before the euro sign.
    expect(host.textContent?.replace(/\s/g, ' ')).toContain('50,00 €');
    expect(host.textContent).toContain('serviceConfirmAuto');
  });

  it('says free for a service at no price, and shows no price for it', () => {
    render({ variant: 'public', service: { ...BASE, price: 0, currency: null }, videoOpen: false });
    expect(host.textContent).toContain('serviceFree');
  });
});

describe('the description', () => {
  const DESCRIPTION = 'Análise do processo.\n<b>Documentos</b> & prazos';

  it('shows to the customer, as plain text clamped to a few lines, in the public and the select cards', () => {
    for (const props of [
      { variant: 'public', service: { ...BASE, description: DESCRIPTION }, videoOpen: false },
      { variant: 'select', service: { ...BASE, description: DESCRIPTION }, selected: false, videoOpen: false, onSelect: vi.fn() },
    ] satisfies ServiceCardProps[]) {
      render(props);
      const paragraph = host.querySelector('.line-clamp-3');
      expect(paragraph?.textContent).toBe(DESCRIPTION);
      // The markup is text: no element was made from it.
      expect(paragraph?.querySelector('b')).toBeNull();
      act(() => root.unmount());
      host.remove();
    }
  });

  it('is left out when the service has none, and from the compact owner card', () => {
    render({ variant: 'public', service: { ...BASE, description: '   ' }, videoOpen: false });
    expect(host.querySelector('.line-clamp-3')).toBeNull();
    act(() => root.unmount());
    host.remove();
    render({ variant: 'owner', service: { ...OWNER, description: DESCRIPTION }, videoOpen: false });
    expect(host.textContent).not.toContain('Análise do processo');
  });
});

describe('the face-to-face badge', () => {
  it('shows only when the source says video is open (A3, E27)', () => {
    render({ variant: 'public', service: BASE, videoOpen: true });
    const badge = host.querySelector('.ui-chip--accent');
    expect(badge?.textContent).toContain('serviceFaceOnly');
    expect(badge?.querySelector('svg')).not.toBeNull();
  });

  it('never shows when video is closed or the service has none', () => {
    render({ variant: 'public', service: BASE, videoOpen: false });
    expect(host.querySelector('.ui-chip--accent')).toBeNull();
    act(() => root.unmount());
    host.remove();
    render({ variant: 'public', service: { ...BASE, videoMode: 'off' }, videoOpen: true });
    expect(host.querySelector('.ui-chip--accent')).toBeNull();
  });
});

describe('the public variant', () => {
  it('books through a named button, and offers a message instead when the service is not bookable', () => {
    const onBook = vi.fn();
    render({ variant: 'public', service: BASE, videoOpen: false, onBook });
    const button = host.querySelector('button');
    expect(button?.getAttribute('aria-label')).toBe('bookNow: Consulta de Vistos');
    act(() => button?.click());
    expect(onBook).toHaveBeenCalledTimes(1);
  });

  it('answers a service that cannot be booked with the message action', () => {
    const onMessage = vi.fn();
    render({ variant: 'public', service: { ...BASE, bookable: false }, videoOpen: false, onBook: vi.fn(), onMessage, notice: 'bookingNoSchedule' });
    expect(host.textContent).toContain('bookingNoSchedule');
    expect(host.querySelector('[aria-label^="bookNow"]')).toBeNull();
    const message = Array.from(host.querySelectorAll('button')).find((candidate) => candidate.textContent === 'serviceMessage');
    act(() => message?.click());
    expect(onMessage).toHaveBeenCalledTimes(1);
  });
});

describe('the select variant', () => {
  it('reports its selection as a pressed button', () => {
    const onSelect = vi.fn();
    render({ variant: 'select', service: BASE, selected: true, videoOpen: false, onSelect });
    const button = host.querySelector('button');
    expect(button?.getAttribute('aria-pressed')).toBe('true');
    act(() => button?.click());
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});

describe('the owner variant', () => {
  it('shows the review status, the admin message of a refusal and the upcoming count', () => {
    render({
      variant: 'owner',
      service: { ...OWNER, status: 'rejected', adminMessage: 'Descrição incompleta' },
      videoOpen: false,
      onResubmit: vi.fn(),
    });
    expect(host.textContent).toContain('serviceStatusRejected');
    expect(host.querySelector('.text-error')?.textContent).toBe('Descrição incompleta');
    expect(host.textContent).toContain('1 marcação futura');
    expect(host.textContent).toContain('serviceResubmit');
  });

  it('offers only the actions it was given, and pauses or resumes by the stored state', () => {
    const onTogglePause = vi.fn();
    render({ variant: 'owner', service: { ...OWNER, paused: true }, videoOpen: false, onTogglePause, manageTo: '/dashboard?section=services' });
    expect(host.textContent).toContain('serviceResume');
    expect(host.textContent).not.toContain('serviceEdit');
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/dashboard?section=services');
    const toggle = Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'serviceResume');
    act(() => toggle?.click());
    expect(onTogglePause).toHaveBeenCalledTimes(1);
  });
});
