// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => ({ cmHelpFeedLabel: 'Ajuda Comunitária' }[key] ?? key), language: 'pt' }) }));
vi.mock('./ui/PlatformMotion', () => ({ usePlatformReducedMotion: () => true }));

import { CommunityHelpFeedCard } from './CommunityHelpFeedCard';
import { feedLocation as location } from '../lib/feedLocation';

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  // The card's entrance animation watches the viewport; jsdom has no IntersectionObserver.
  IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } },
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const row = (extra: Record<string, unknown> = {}) => ({
  id: 'h1', title: 'Legalização', city: null, country_name: 'Portugal', currency: 'EUR', target_amount: 100, confirmed_gross: 100, progress_pct: 100, timestamp: new Date().toISOString(), ...extra,
});

describe('the community-help card in the feed', () => {
  it('shows the section title once and a separate rail card per request', () => {
    act(() => root.render(
      <MemoryRouter>
        <CommunityHelpFeedCard requests={[row(), row({ id: 'h2', title: 'Renda' })]} />
      </MemoryRouter>,
    ));
    const heading = host.querySelector('h2');
    expect(heading?.textContent).toBe('Ajuda Comunitária');
    expect(host.querySelector('[data-testid="community-help-rail"]')).toBeTruthy();
    expect(host.querySelectorAll('[data-testid^="community-help-card-"]')).toHaveLength(2);
    expect(host.querySelector('[data-testid="community-help-card-h1"]')?.textContent).toContain('Legalização');
    expect(host.querySelector('[data-testid="community-help-card-h2"]')?.textContent).toContain('Renda');
    expect(host.querySelector('.lucide-hand-heart')).toBeNull();
    expect(host.textContent).not.toContain('cmHelpSectionTitle');
    expect(host.textContent).toContain('100%');
    // Rail uses the Notifications-matching phone inset (no single full-width shell).
    expect(host.querySelector('[data-testid="community-help-rail"]')?.className ?? '').toContain('px-1');
    expect(host.querySelector('[data-testid="community-help-rail"]')?.className ?? '').toContain('sm:px-0');
  });

  it('shows the purpose under the title, and nothing extra when the request has none', () => {
    act(() => root.render(<MemoryRouter><CommunityHelpFeedCard requests={[row({ description: '  Preciso de ajuda para pagar a legalização da minha família.  ' })]} /></MemoryRouter>));
    const title = host.querySelector('.ui-row-title')!;
    const purpose = title.nextElementSibling!;
    expect(purpose.textContent).toBe('Preciso de ajuda para pagar a legalização da minha família.');
    expect(purpose.className).toContain('line-clamp-3');
    act(() => root.render(<MemoryRouter><CommunityHelpFeedCard requests={[row({ description: '   ' })]} /></MemoryRouter>));
    expect(host.querySelector('.ui-row-title')!.nextElementSibling?.className ?? '').not.toContain('line-clamp-3');
  });

  it('shows the whole location, with no leading comma and no cut-off', () => {
    act(() => root.render(<MemoryRouter><CommunityHelpFeedCard requests={[row()]} /></MemoryRouter>));
    const place = host.querySelector('.lucide-map-pin')!.nextElementSibling!;
    expect(place.textContent).toBe('Portugal');
    expect(place.className).not.toContain('truncate');
    expect(location({ city: 'Porto', country_name: 'Portugal' })).toBe('Porto, Portugal');
    expect(location({ city: ' Porto ', country_name: undefined })).toBe('Porto');
    expect(location({ city: null, country_name: undefined })).toBe('');
  });
});
