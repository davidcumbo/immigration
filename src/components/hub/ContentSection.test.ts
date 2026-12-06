// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  fetchHubAnalytics: vi.fn(),
}));

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer-1' }, session: null }) }));
vi.mock('../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('../../lib/professionalHub', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/professionalHub')>()),
  fetchHubAnalytics: mocks.fetchHubAnalytics,
}));
vi.mock('../CreatePostModal', () => ({ CreatePostModal: () => createElement('div', { 'data-testid': 'create-post-modal' }) }));
vi.mock('../StoryComposer', () => ({ StoryComposer: () => createElement('div', { 'data-testid': 'story-composer' }) }));
vi.mock('../shorts/ShortComposer', () => ({ default: () => createElement('div', { 'data-testid': 'short-composer' }) }));
vi.mock('../../lib/shortsClient', () => ({
  fetchShortsConfig: vi.fn(async () => ({
    enabled: true,
    publishing_enabled: true,
    processing_enabled: true,
    sponsored_enabled: false,
  })),
}));

import { ContentSection } from './ContentSection';

const seen = { path: '' };
function Probe() {
  const location = useLocation();
  seen.path = `${location.pathname}${location.search}`;
  return null;
}

let host: HTMLDivElement;
let root: Root;

async function renderSection() {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => {
    root.render(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, { initialEntries: ['/dashboard?section=content'] }, createElement(ContentSection), createElement(Probe))));
  });
  for (let turn = 0; turn < 4; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

const button = (label: string) => Array.from(host.querySelectorAll('button')).find((node) => node.textContent === label || node.getAttribute('aria-label') === label);
const createBtn = (id: string) => host.querySelector(`button[data-create="${id}"]`) as HTMLButtonElement | null;

beforeEach(() => {
  mocks.fetchHubAnalytics.mockResolvedValue({ posts: 37, followers: 842 });
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.clearAllMocks();
});

describe('Conteúdo', () => {
  it('shows the posts, the followers and the Shorts in cards, and the creator economy as not available yet', async () => {
    await renderSection();
    const titles = Array.from(host.querySelectorAll('.dash-card-title')).map((node) => node.textContent);
    expect(titles).toEqual(['hubNavContent', 'posts', 'hubFunnelFollowers', 'shorts', 'hubCreatorEconomy']);
    expect(host.querySelector('.hubd-locked')?.textContent).toContain('hubNotAvailableYet');
  });

  it('offers every create action in one organised strip with thin buttons', async () => {
    await renderSection();
    const strip = host.querySelector('.hubd-content-create');
    expect(strip).not.toBeNull();
    expect(Array.from(strip!.querySelectorAll('button[data-create]')).map((node) => node.getAttribute('data-create'))).toEqual([
      'article', 'short', 'post', 'story', 'service',
    ]);
    for (const btn of strip!.querySelectorAll('button')) {
      expect(btn.className).toContain('dash-btn');
      expect(btn.className).toContain('hubd-content-create-btn');
      expect(btn.className).not.toContain('dash-btn--ink');
    }
  });

  it('hands articles and services to the surfaces that own them, and opens post/story composers here', async () => {
    await renderSection();
    await act(async () => button('dashOpen')?.click());
    expect(seen.path).toBe('/profile?tab=posts');

    await act(async () => createBtn('article')?.click());
    expect(seen.path).toBe('/blog');

    await act(async () => createBtn('service')?.click());
    expect(seen.path).toBe('/dashboard?section=services&create=1');

    await act(async () => createBtn('post')?.click());
    expect(host.querySelector('[data-testid="create-post-modal"]')).not.toBeNull();

    await act(async () => createBtn('story')?.click());
    expect(host.querySelector('[data-testid="story-composer"]')).not.toBeNull();
  });

  it('says in red that the numbers could not be read, with a way to ask again, and shows none of the cards', async () => {
    mocks.fetchHubAnalytics.mockRejectedValue(new Error('down'));
    await renderSection();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('hubLoadError');
    expect(Array.from(host.querySelectorAll('.dash-card-title')).map((node) => node.textContent)).toEqual(['hubNavContent']);
    // Create actions stay available even when metrics fail.
    expect(host.querySelectorAll('button[data-create]')).toHaveLength(5);

    mocks.fetchHubAnalytics.mockResolvedValue({ posts: 1, followers: 2 });
    await act(async () => button('retry')?.click());
    for (let turn = 0; turn < 3; turn += 1) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelectorAll('.dash-card-title')).toHaveLength(5);
  });
});
