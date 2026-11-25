/** @vitest-environment jsdom */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';

const mocks = vi.hoisted(() => ({
  fetchSimilar: vi.fn(async () => [] as { id: string; name: string; avatarUrl: string | null; reason: string }[]),
  open: null as null | ((seed: { id: string; name?: string | null }) => void),
}));

vi.mock('../lib/AuthContext', () => ({
  useAuth: () => ({ session: { user: { id: 'viewer' }, access_token: 'tok' } }),
}));
vi.mock('../lib/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}));
vi.mock('../lib/similarAfterAccompany', () => ({
  fetchSimilarToSeed: (...args: unknown[]) => mocks.fetchSimilar(...args),
  subscribeSimilarAfterAccompany: (listen: (seed: { id: string; name?: string | null }) => void) => {
    mocks.open = listen;
    return () => { mocks.open = null; };
  },
}));
vi.mock('./PeopleSuggestions', () => ({
  SuggestedPersonCard: (p: { person: { name: string } }) => <li data-person={p.person.name} />,
}));

import { SimilarAfterAccompanyHost } from './SimilarAfterAccompanyHost';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  mocks.fetchSimilar.mockReset();
  mocks.fetchSimilar.mockResolvedValue([]);
  mocks.open = null;
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function mount() {
  await act(async () => {
    root.render(
      <MemoryRouter>
        <SimilarAfterAccompanyHost />
      </MemoryRouter>,
    );
  });
}

async function flushFetch() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('SimilarAfterAccompanyHost', () => {
  it('draws nothing when the Worker answers empty', async () => {
    mocks.fetchSimilar.mockResolvedValueOnce([]);
    await mount();
    await act(async () => { mocks.open?.({ id: 'seed-1', name: 'Ana' }); });
    await flushFetch();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it('shows the horizontal rail when similar people arrive', async () => {
    mocks.fetchSimilar.mockResolvedValueOnce([
      { id: 'p1', name: 'Bia', avatarUrl: null, reason: 'same_city' },
    ]);
    await mount();
    await act(async () => { mocks.open?.({ id: 'seed-1', name: 'Ana' }); });
    await flushFetch();
    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();
    expect(dialog?.textContent).toContain('similarAfterAccompanyTitleNamed');
    expect(document.body.querySelector('[data-person="Bia"]')).toBeTruthy();
  });
});
