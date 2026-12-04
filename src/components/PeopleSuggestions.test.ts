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
const person = {
  id: 'ana',
  name: '<img onerror=alert(1)>',
  avatarUrl: '',
  reason: 'recent' as const,
  proofCount: 0,
  proofAvatars: [] as string[],
};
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
  it('wraps long names and reason phrases on feed tiles', () => {
    const long = {
      id: 'bia',
      name: 'Al Jazeera English Channel Name',
      avatarUrl: '',
      reason: 'same_city' as const,
      proofCount: 0,
      proofAvatars: [] as string[],
    };
    render(React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
      person: long, onDismiss: vi.fn(),
    })));
    const name = host.querySelector('p.suggestion-name') as HTMLParagraphElement;
    const reason = host.querySelector('p.suggestion-reason') as HTMLParagraphElement;
    expect(name?.textContent).toBe(long.name);
    expect(name?.className).toContain('suggestion-name');
    expect(name?.className).not.toMatch(/\btruncate\b/);
    expect(reason?.className).toContain('suggestion-reason');
    expect(reason?.className).not.toMatch(/\btruncate\b/);
    expect(host.querySelector('.suggestion-card--feed')).not.toBeNull();
  });
  it('uses a large 160px avatar that fills the upper face', () => {
    render(React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
      person, onDismiss: vi.fn(),
    })));
    const face = host.querySelector('.suggestion-card-face a > *') as HTMLElement;
    expect(face?.className).toContain('h-[160px]');
    expect(face?.className).toContain('w-[160px]');
  });
  it('locks the suggestion card to a fixed 212×318', () => {
    render(React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
      person, onDismiss: vi.fn(),
    })));
    const card = host.querySelector('.suggestion-card--feed') as HTMLElement;
    expect(card?.className).toContain('w-[212px]');
    expect(card?.className).toContain('h-[318px]');
    expect(card?.className).not.toContain('min-h-[318px]');
  });
  it('tucks Acompanhar under the face like the feed comment field', () => {
    render(React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
      person, onDismiss: vi.fn(),
    })));
    expect(host.querySelector('.suggestion-card-action-slot')).not.toBeNull();
    expect(host.querySelector('.suggestion-card-action--comment')).not.toBeNull();
    expect(host.querySelector('.suggestion-card-face')?.className).toContain('rounded-[var(--ui-radius)]');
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
  it('stacks glass Shorts tiles without the feed tuck', () => {
    render(React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
      person, borderless: true, onDismiss: vi.fn(),
    })));
    const card = host.querySelector('.suggestion-card--on-glass') as HTMLElement;
    expect(card).not.toBeNull();
    expect(card.className).not.toContain('suggestion-card--feed');
    expect(host.querySelector('.suggestion-avatar')).not.toBeNull();
    expect(host.querySelector('.suggestion-avatar-face')).not.toBeNull();
    expect(host.querySelector('.suggestion-card-action-slot')).not.toBeNull();
    expect(host.querySelector('.suggestion-card-action--comment')).toBeNull();
    expect(host.querySelector('.suggestion-card-face')).toBeNull();
  });
});
