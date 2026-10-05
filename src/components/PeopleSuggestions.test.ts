// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PeopleSuggestions, SuggestedPersonCard } from './PeopleSuggestions';

vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key }) }));
vi.mock('./AccompanyButton', () => ({ AccompanyButton: () => React.createElement('button', null, 'Acompanhar') }));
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
});
