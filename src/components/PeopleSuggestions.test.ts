// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PeopleSuggestions, SuggestedPersonCard } from './PeopleSuggestions';

vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key }) }));
vi.mock('./AccompanyButton', () => ({
  AccompanyButton: (props: { className?: string }) =>
    React.createElement('div', { className: props.className },
      React.createElement('button', { type: 'button' }, 'Acompanhar')),
}));
vi.mock('../lib/recommendations/signals', () => ({ recordImpressions: vi.fn() }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const person = { id: 'ana', name: '<img onerror=alert(1)>', avatarUrl: undefined, reason: 'recent' as const };
let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement;
function render(child: React.ReactNode) {
  host = document.createElement('div'); document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(React.createElement(MemoryRouter, null, child)));
}
afterEach(() => { act(() => root?.unmount()); host?.remove(); });

describe('people suggestions controls', () => {
  it('links Ver tudo to discovery and escapes profile text', () => {
    render(React.createElement(PeopleSuggestions, { people: [person], onDismiss: vi.fn() }));
    expect(host.querySelector('a[href="/people"]')?.textContent).toBe('seeAll');
    expect(host.querySelector('a[href="/profile/ana"]')).not.toBeNull();
    expect(host.querySelector('[onerror]')).toBeNull();
    expect(host.textContent).toContain(person.name);
  });
  it('dismisses the selected person and disables duplicate writes while pending', () => {
    const dismiss = vi.fn();
    render(React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
      person, compact: true, onDismiss: dismiss,
    })));
    const button = host.querySelector('button[aria-label]') as HTMLButtonElement;
    act(() => button.click());
    expect(dismiss).toHaveBeenCalledWith('ana');
    act(() => root!.render(React.createElement(MemoryRouter, null,
      React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
        person, compact: true, onDismiss: dismiss, dismissingId: 'ana',
      })))));
    expect((host.querySelector('button[aria-label]') as HTMLButtonElement).disabled).toBe(true);
  });
  it('does not leave an empty rail when there are no recommendations', () => {
    render(React.createElement(PeopleSuggestions, { people: [], onDismiss: vi.fn() }));
    expect(host.querySelector('section')).toBeNull();
  });
  it('shows the full name and reason on feed tiles — no truncate / ellipsis classes', () => {
    const long = {
      id: 'bia',
      name: 'Al Jazeera English Channel Name',
      avatarUrl: undefined,
      reason: 'same_city' as const,
    };
    render(React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
      person: long, onDismiss: vi.fn(),
    })));
    const name = host.querySelector('p.font-bold') as HTMLParagraphElement;
    const reason = name?.nextElementSibling as HTMLParagraphElement;
    expect(name?.textContent).toBe(long.name);
    expect(name?.className).not.toMatch(/\btruncate\b/);
    expect(reason?.className).not.toMatch(/\btruncate\b/);
    expect(host.querySelector('.suggestion-card--feed')).not.toBeNull();
  });
  it('keeps the rail avatar at a fixed 72px — same size as community tiles', () => {
    render(React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
      person, onDismiss: vi.fn(),
    })));
    const face = host.querySelector('.suggestion-card--feed a > *') as HTMLElement;
    expect(face?.className).toContain('h-[72px]');
    expect(face?.className).toContain('w-[72px]');
    expect(face?.className).not.toContain('sm:h-20');
  });
  it('matches the reference suggestion card size (212×318 min)', () => {
    render(React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
      person, onDismiss: vi.fn(),
    })));
    const card = host.querySelector('.suggestion-card--feed') as HTMLElement;
    expect(card?.className).toContain('w-[212px]');
    expect(card?.className).toContain('min-h-[318px]');
    expect(card?.className).not.toMatch(/(?:^|\s)h-\[318px\](?:\s|$)/);
  });
  it('glues Acompanhar like the feed comment field, on accent', () => {
    render(React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
      person, onDismiss: vi.fn(),
    })));
    const action = host.querySelector('.suggestion-card-action--comment') as HTMLElement;
    expect(action).not.toBeNull();
    expect(host.querySelector('.suggestion-card--feed')?.className).toContain('rounded-[var(--ui-radius)]');
  });
  it('shows overlapping companion avatars and a proof line when present', () => {
    const withProof = {
      ...person,
      id: 'carla',
      name: 'Carla Mendes',
      reason: 'mutual_companions' as const,
      proofCount: 3,
      proofAvatars: ['/a1.webp', '/a2.webp', '/a3.webp'],
    };
    render(React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
      person: withProof, onDismiss: vi.fn(),
    })));
    const proof = host.querySelector('.suggestion-proof') as HTMLElement;
    expect(proof).not.toBeNull();
    expect(proof.querySelectorAll('img')).toHaveLength(3);
    expect(proof.querySelectorAll('img')[0]?.className).toContain('h-4');
    expect(proof.querySelectorAll('img')[0]?.className).toContain('w-4');
    expect(proof.textContent).toContain('recProofMutual');
  });
});
