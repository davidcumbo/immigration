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
  it('shows only the avatar and name on feed tiles (no reason, proof or Acompanhar)', () => {
    const long = {
      id: 'bia',
      name: 'Al Jazeera English Channel Name',
      avatarUrl: '',
      reason: 'same_city' as const,
      proofCount: 3,
      proofAvatars: ['/a1.webp', '/a2.webp'],
    };
    render(React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
      person: long, onDismiss: vi.fn(),
    })));
    const name = host.querySelector('p.suggestion-name') as HTMLParagraphElement;
    expect(name?.textContent).toBe(long.name);
    expect(host.querySelector('.suggestion-reason')).toBeNull();
    expect(host.querySelector('.suggestion-proof')).toBeNull();
    expect(host.querySelector('.suggestion-card-action-slot')).toBeNull();
    expect(host.querySelector('.suggestion-card--mini')).not.toBeNull();
    expect(host.querySelector('.suggestion-card--feed')).not.toBeNull();
  });
  it('uses a compact avatar on feed tiles', () => {
    render(React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
      person, onDismiss: vi.fn(),
    })));
    const face = host.querySelector('.suggestion-avatar-face') as HTMLElement;
    expect(face?.className).toContain('h-14');
    expect(face?.className).toContain('w-14');
    expect(face?.className).not.toContain('h-[160px]');
  });
  it('locks the mini feed card to a narrow column, not 212×318', () => {
    render(React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
      person, onDismiss: vi.fn(),
    })));
    const card = host.querySelector('.suggestion-card--feed') as HTMLElement;
    expect(card?.className).toContain('w-[88px]');
    expect(card?.className).not.toContain('h-[318px]');
    expect(card?.className).not.toContain('w-[212px]');
  });
  it('can restore the full feed card with the tucked follow band', () => {
    render(React.createElement(PeopleSuggestions, {
      people: [person],
      onDismiss: vi.fn(),
      feedStyle: 'card',
    }));
    const card = host.querySelector('.suggestion-card--feed') as HTMLElement;
    expect(card).not.toBeNull();
    expect(card.className).not.toContain('suggestion-card--mini');
    const face = host.querySelector('.suggestion-card-face') as HTMLElement;
    expect(face).not.toBeNull();
    expect(face.className).toContain('bg-surface-2');
    expect(face.className).toContain('rounded-[var(--ui-radius)]');
    expect(host.querySelector('.suggestion-card-action-slot')).not.toBeNull();
    const action = host.querySelector('.suggestion-card-action--comment') as HTMLElement;
    expect(action).not.toBeNull();
    expect(action.className).toMatch(/!block|block/);
    expect(action.className).toMatch(/\bw-full\b/);
    expect(host.querySelector('.suggestion-reason')).not.toBeNull();
    expect(host.querySelector('section')?.className).toContain('rounded-xl');
    const rail = host.querySelector('ul.suggestion-rail') as HTMLElement;
    expect(rail?.style.touchAction).toBe('pan-x pan-y');
    expect(card.className).toContain('suggestion-card--rail');
  });
  it('keeps Acompanhar on glass Shorts tiles with the feed tuck band', () => {
    render(React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
      person, borderless: true, onDismiss: vi.fn(),
    })));
    const card = host.querySelector('.suggestion-card--on-glass') as HTMLElement;
    expect(card).not.toBeNull();
    expect(card.className).not.toContain('suggestion-card--feed');
    expect(host.querySelector('.suggestion-avatar')).not.toBeNull();
    expect(host.querySelector('.suggestion-avatar-face')).not.toBeNull();
    expect(host.querySelector('.suggestion-card-face')).not.toBeNull();
    expect(host.querySelector('.suggestion-card-action-slot')).not.toBeNull();
    expect(host.querySelector('.suggestion-card-action--comment')).not.toBeNull();
  });
  it('does not force a live-story ring on glass Shorts tiles without active stories', () => {
    render(React.createElement('ul', null, React.createElement(SuggestedPersonCard, {
      person, borderless: true, onDismiss: vi.fn(),
    })));
    expect(host.querySelector('[data-story-ring]')).toBeNull();
  });
});
