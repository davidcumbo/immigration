// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpecialistsSuggestions } from './SpecialistsSuggestions';

vi.mock('../lib/LanguageContext', () => ({
  useLanguage: () => ({
    t: (key: string) => key,
    translateValue: (value: string) => value,
  }),
}));
vi.mock('./AccompanyButton', () => ({
  AccompanyButton: (props: { className?: string }) =>
    React.createElement('div', { className: props.className },
      React.createElement('button', { type: 'button' }, 'Acompanhar')),
}));
vi.mock('../lib/recommendations/signals', () => ({
  recordImpressions: vi.fn(),
  recordRecEvent: vi.fn(),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const specialists = [
  {
    id: 'biz-1',
    owner_id: 'owner-1',
    business_name: 'Dav Cumbo',
    categories: ['Specialist'],
    logo_url: null,
    is_verified: true,
  },
  {
    id: 'biz-2',
    owner_id: 'owner-2',
    business_name: 'Jeremias Jr',
    categories: ['Advogados de Imigração'],
    logo_url: null,
    is_verified: false,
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
afterEach(() => { act(() => root?.unmount()); host?.remove(); });

describe('SpecialistsSuggestions', () => {
  it('reuses the people feed card chrome (not a separate bordered tile)', () => {
    render(React.createElement(SpecialistsSuggestions, { specialists }));
    const cards = host.querySelectorAll('.suggestion-card--feed');
    expect(cards.length).toBe(2);
    expect(host.querySelector('.suggestion-card--mini')).toBeNull();
    expect(host.querySelector('.suggestion-card-face')?.className).toContain('bg-surface-2');
    expect(host.querySelector('.suggestion-card-action-slot')).not.toBeNull();
    expect(host.querySelector('.suggestion-card-action--comment')).not.toBeNull();
    // Old specialists strip used bordered surface tiles — those must stay gone.
    expect(host.querySelector('button.rounded-2xl.border')).toBeNull();
    expect(host.querySelector('a[href="/specialists"]')?.textContent).toBe('seeAll');
    expect(host.querySelector('a[href="/profile/owner-1"]')).not.toBeNull();
    expect(host.textContent).toContain('Dav Cumbo');
    expect(host.textContent).toContain('Advogados de Imigração');
  });

  it('dismisses a specialist tile from the rail', () => {
    render(React.createElement(SpecialistsSuggestions, { specialists }));
    const dismiss = host.querySelector('button[aria-label="peopleDismiss: Dav Cumbo"]') as HTMLButtonElement;
    expect(dismiss).not.toBeNull();
    act(() => dismiss.click());
    expect(host.textContent).not.toContain('Dav Cumbo');
    expect(host.textContent).toContain('Jeremias Jr');
    expect(host.querySelectorAll('.suggestion-card--feed').length).toBe(1);
  });

  it('renders nothing when every specialist was dismissed or the list is empty', () => {
    render(React.createElement(SpecialistsSuggestions, { specialists: [] }));
    expect(host.querySelector('section')).toBeNull();
  });
});
