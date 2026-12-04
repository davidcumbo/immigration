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
};

describe('GroupTopicFeedCard', () => {
  it('paints the topic colour and puts the group name under the card', () => {
    act(() => {
      root.render(
        <MemoryRouter>
          <GroupTopicFeedCard topic={topic} />
        </MemoryRouter>,
      );
    });
    const link = host.querySelector('a');
    expect(link?.getAttribute('href')).toBe(
      `/chat-group/${topic.group_id}?topic=${topic.id}`,
    );
    expect(link?.getAttribute('style') || '').toMatch(/background-color:\s*rgb\(29,\s*155,\s*240\)/i);
    expect(host.textContent).toContain('Visa tips');
    expect(host.textContent).toContain('groupTopicFeedAccess');
    const under = host.querySelector('p.text-muted-foreground');
    expect(under?.textContent).toBe('Lisboa Community');
    expect(link?.contains(under)).toBe(false);
  });
});
