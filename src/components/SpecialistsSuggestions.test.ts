// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpecialistsSuggestions } from './SpecialistsSuggestions';
import type { SuggestedSpecialistPerson } from '../lib/specialistSuggestions';

const openBooking = vi.fn();
const onDismiss = vi.fn();

vi.mock('../lib/LanguageContext', () => ({
  useLanguage: () => ({
    t: (key: string) => key,
    translateValue: (value: string) => value,
  }),
}));
vi.mock('../lib/AuthContext', () => ({
  useAuth: () => ({ session: { user: { id: 'viewer' } } }),
}));
vi.mock('../lib/BookingContext', () => ({
  useBooking: () => ({ openBooking }),
}));
vi.mock('./AccompanyButton', () => ({
  AccompanyButton: () => React.createElement('button', { type: 'button' }, 'Acompanhar'),
}));
vi.mock('../lib/recommendations/signals', () => ({
  recordImpressions: vi.fn(),
  recordRecEvent: vi.fn(),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const specialists: SuggestedSpecialistPerson[] = [
  {
    id: 'owner-1',
    businessId: 'biz-1',
    name: 'Dav Cumbo',
    avatarUrl: '',
    reason: 'discovery',
    proofCount: 4,
    proofAvatars: ['/a1.webp'],
    proofLabel: '4 people booked this specialist',
  },
  {
    id: 'owner-2',
    businessId: 'biz-2',
    name: 'Jeremias Jr',
    avatarUrl: '',
    reason: 'discovery',
    proofCount: 0,
    proofAvatars: [],
    reasonLabel: 'Advogados de Imigração',
  },
];

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement;
function render(child: React.ReactNode) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(React.createElement(MemoryRouter, null, child)));
}
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  openBooking.mockClear();
  onDismiss.mockClear();
});

describe('SpecialistsSuggestions', () => {
  it('reuses the people feed card with Agendar and booking proof', () => {
    render(React.createElement(SpecialistsSuggestions, {
      specialists,
      onDismiss,
    }));
    expect(host.querySelectorAll('.suggestion-card--feed').length).toBe(2);
    expect(host.querySelector('.suggestion-card-action--comment')).not.toBeNull();
    expect(host.textContent).toContain('scheduleBtn');
    expect(host.textContent).not.toContain('Acompanhar');
    expect(host.textContent).toContain('4 people booked this specialist');
    expect(host.textContent).toContain('Advogados de Imigração');
    expect(host.querySelector('.suggestion-proof')).not.toBeNull();
  });

  it('opens booking and dismisses by business id', () => {
    render(React.createElement(SpecialistsSuggestions, {
      specialists,
      onDismiss,
    }));
    const schedule = host.querySelector('button[aria-label="scheduleBtn: Dav Cumbo"]') as HTMLButtonElement;
    act(() => schedule.click());
    expect(openBooking).toHaveBeenCalledWith('biz-1');
    const dismiss = host.querySelector('button[aria-label="peopleDismiss: Dav Cumbo"]') as HTMLButtonElement;
    act(() => dismiss.click());
    expect(onDismiss).toHaveBeenCalledWith('biz-1');
  });

  it('renders nothing when the list is empty', () => {
    render(React.createElement(SpecialistsSuggestions, {
      specialists: [],
      onDismiss,
    }));
    expect(host.querySelector('section')).toBeNull();
  });
});
