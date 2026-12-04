// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/LanguageContext', () => ({
  useLanguage: () => ({
    t: (key: string) => key,
    language: 'en',
  }),
}));
vi.mock('./ui/PlatformMotion', () => ({ usePlatformReducedMotion: () => true }));

import { GroupTopicFeedCard } from './GroupTopicFeedCard';

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } },
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const topic = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Visa tips',
  color: '#1d9bf0',
  group_id: '33333333-3333-4333-8333-333333333333',
  group_name: 'Lisboa Community',
  expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  created_at: new Date().toISOString(),
  is_member: true,
  message_count: 2,
  viral: true,
  participant_avatars: ['/a1.webp', '/a2.webp'],
  participant_count: 2,
  group_banner_url: '/group-cover.webp',
  group_flag: '',
};

describe('GroupTopicFeedCard', () => {
  it('centres a short coloured face and keeps the CTA beside the group name', () => {
    act(() => {
      root.render(
        <MemoryRouter>
          <GroupTopicFeedCard topic={topic} />
        </MemoryRouter>,
      );
    });
    const cardRoot = host.firstElementChild as HTMLElement;
    expect(cardRoot?.className).toMatch(/\bw-full\b/);
    expect(cardRoot?.className).toMatch(/\bmin-w-0\b/);
    const link = host.querySelector('a');
    expect(link?.getAttribute('href')).toBe(
      `/chat-group/${topic.group_id}?topic=${topic.id}`,
    );
    expect(link?.getAttribute('style') || '').not.toMatch(/background-color/);
    const face = link?.querySelector('div');
    expect(face?.getAttribute('style') || '').toMatch(/background-color:\s*rgb\(29,\s*155,\s*240\)/i);
    expect(face?.className).toMatch(/text-center/);
    expect(host.textContent).toContain('Visa tips');
    expect(host.textContent).toContain('groupTopicFeedLabelFeatured');
    expect(host.textContent).toContain('groupTopicFeedAccess');
    const imgs = [...host.querySelectorAll('img')];
    expect(imgs.some((img) => (img.getAttribute('src') || '').includes('group-cover'))).toBe(true);
    const participantImgs = imgs.filter((img) => (img.getAttribute('src') || '').includes('/a'));
    expect(participantImgs).toHaveLength(2);
    expect(participantImgs.every((img) => face?.contains(img))).toBe(true);
    // Group avatar sits inside the coloured face (top-left), so Home/Search share one full-column width.
    expect(face?.querySelector('.absolute.left-2.top-2')).toBeTruthy();
    const shell = host.querySelector('[data-motion-reveal]') as HTMLElement | null;
    expect(shell?.className).toMatch(/\bw-full\b/);
    expect(shell?.className).toMatch(/\bmin-w-0\b/);
    const under = [...host.querySelectorAll('p')].find((p) => p.textContent === 'Lisboa Community');
    expect(under).toBeTruthy();
    expect(face?.contains(under!)).toBe(false);
    expect(under?.parentElement?.className).toMatch(/justify-between/);
    expect(under?.parentElement?.textContent).toContain('groupTopicFeedAccess');
    const access = [...host.querySelectorAll('span')].find((el) => el.textContent === 'groupTopicFeedAccess');
    expect(access).toBeTruthy();
    expect(access?.className).toMatch(/bg-transparent/);
    expect(access?.className).toMatch(/border-0/);
    expect(access?.getAttribute('style') || '').not.toMatch(/background-color/);
  });

  it('uses a trending eyebrow for sparse non-member topics', () => {
    act(() => {
      root.render(
        <MemoryRouter>
          <GroupTopicFeedCard topic={{ ...topic, is_member: false, viral: true }} />
        </MemoryRouter>,
      );
    });
    expect(host.textContent).toContain('groupTopicFeedLabelTrending');
  });
});
