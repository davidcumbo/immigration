// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommunitySuggestions, SuggestedCommunityCard } from './CommunitySuggestions';
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../lib/recommendations/signals', () => ({ recordImpressions: vi.fn(), recordRecEvent: vi.fn() }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const community = { id: 'one', name: '<img onerror=alert(1)>', description: '<script>bad</script>', members: 20, reason: 'country' as const, bannerUrl: undefined, flag: '' };
let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement;
function render(child: React.ReactNode) {
  host = document.createElement('div'); document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(React.createElement(MemoryRouter, null, child)));
}
afterEach(() => { act(() => root?.unmount()); host?.remove(); });
describe('community suggestion cards', () => {
  it('links discovery and community details and renders untrusted text safely', () => {
    render(React.createElement(CommunitySuggestions, { communities: [community], onDismiss: vi.fn(), onJoin: vi.fn(), busy: false }));
    expect(host.querySelector('a[href="/discover-communities"]')?.textContent).toBe('seeAll');
    expect(host.querySelector('a[href="/chat-group/one"]')).not.toBeNull();
    expect(host.querySelector('script, [onerror]')).toBeNull();
    expect(host.textContent).toContain(community.name);
  });
  it('keeps join and dismiss separate and locks writes while a mutation is pending', () => {
    const onJoin = vi.fn(), onDismiss = vi.fn();
    render(React.createElement('ul', null, React.createElement(SuggestedCommunityCard, { community, compact: true, onJoin, onDismiss, busy: false })));
    act(() => (host.querySelector('button[aria-label^="communitySuggestionJoin"]') as HTMLButtonElement).click());
    expect(onJoin).toHaveBeenCalledWith('one');
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => (host.querySelector('button[aria-label^="communitySuggestionDismiss"]') as HTMLButtonElement).click());
    expect(onDismiss).toHaveBeenCalledWith('one');
    act(() => root!.render(React.createElement(MemoryRouter, null, React.createElement('ul', null,
      React.createElement(SuggestedCommunityCard, { community, compact: true, onJoin, onDismiss, busy: true, joiningId: 'one' })))));
    expect([...host.querySelectorAll('button')].every((button) => button.disabled)).toBe(true);
  });
  it.each([false, true])('shows the group flag ahead of its banner (compact=%s)', (compact) => {
    render(React.createElement('ul', null, React.createElement(SuggestedCommunityCard, {
      community: { ...community, flag: '\u{1f1e6}\u{1f1f4}', bannerUrl: '/group-cover.webp' },
      compact, onJoin: vi.fn(), onDismiss: vi.fn(), busy: false,
    })));
    const img = host.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('https://flagcdn.com/w160/ao.png');
    expect(img.getAttribute('srcset')).toBe('https://flagcdn.com/w320/ao.png 2x');
    expect(img.className).toContain('object-cover');
    expect(img.className).not.toContain('object-contain');
    if (!compact) {
      const face = img.parentElement as HTMLElement;
      expect(face.className).toContain('h-14');
      expect(face.className).toContain('w-14');
      const card = host.querySelector('.suggestion-card--feed') as HTMLElement;
      expect(card?.className).toContain('suggestion-card--mini');
      expect(card?.className).toContain('w-[88px]');
      expect(card?.className).not.toContain('h-[318px]');
      expect(host.querySelector('.suggestion-card-action-slot')).toBeNull();
      expect(host.querySelector('.suggestion-reason')).toBeNull();
    }
    act(() => img.dispatchEvent(new Event('error')));
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toContain('\u{1f1e6}\u{1f1f4}');
  });
  it('shows only the avatar and name on feed tiles', () => {
    render(React.createElement('ul', null, React.createElement(SuggestedCommunityCard, {
      community: { ...community, members: 40, bannerUrl: '/group-cover.webp' },
      onJoin: vi.fn(), onDismiss: vi.fn(), busy: false,
    })));
    expect(host.querySelector('p.suggestion-name')?.textContent).toBe(community.name);
    expect(host.textContent).not.toContain('members');
    expect(host.querySelector('.suggestion-reason')).toBeNull();
    expect(host.querySelector('button[aria-label^="communitySuggestionJoin"]')).toBeNull();
    expect(host.querySelector('button[aria-label^="communitySuggestionDismiss"]')).toBeNull();
  });
  it('can restore the full feed card with the tucked join band', () => {
    render(React.createElement(CommunitySuggestions, {
      communities: [{ ...community, members: 40, bannerUrl: '/group-cover.webp' }],
      feedStyle: 'card',
      onDismiss: vi.fn(),
      onJoin: vi.fn(),
      busy: false,
    }));
    const card = host.querySelector('.suggestion-card--feed') as HTMLElement;
    expect(card).not.toBeNull();
    expect(card.className).not.toContain('suggestion-card--mini');
    expect(host.querySelector('.suggestion-card-face')).not.toBeNull();
    expect(host.querySelector('.suggestion-card-action-slot')).not.toBeNull();
    expect(host.querySelector('.suggestion-card-action--comment')).not.toBeNull();
    expect(host.textContent).toContain('members');
  });
  it('keeps a safe banner fallback for a group without a flag', () => {
    render(React.createElement('ul', null, React.createElement(SuggestedCommunityCard, {
      community: { ...community, bannerUrl: '/group-cover.webp' },
      onJoin: vi.fn(), onDismiss: vi.fn(), busy: false,
    })));
    expect(host.querySelector('img')?.getAttribute('src')).toBe('/group-cover.webp');
  });
  it('omits empty suggestion rails', () => {
    render(React.createElement(CommunitySuggestions, { communities: [], onDismiss: vi.fn(), onJoin: vi.fn(), busy: false }));
    expect(host.querySelector('section')).toBeNull();
  });
  it('keeps Aderir on glass Shorts tiles', () => {
    render(React.createElement('ul', null, React.createElement(SuggestedCommunityCard, {
      community, borderless: true, onJoin: vi.fn(), onDismiss: vi.fn(), busy: false,
    })));
    const card = host.querySelector('.suggestion-card--on-glass') as HTMLElement;
    expect(card).not.toBeNull();
    expect(card.className).not.toContain('suggestion-card--feed');
    expect(host.querySelector('.suggestion-avatar')).not.toBeNull();
    expect(host.querySelector('.suggestion-card-action-slot')).not.toBeNull();
    expect(host.querySelector('.suggestion-card-face')).toBeNull();
  });
});
