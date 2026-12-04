/** @vitest-environment jsdom */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';

const mocks = vi.hoisted(() => ({
  fetchSimilar: vi.fn(async () => [] as { id: string; name: string; avatarUrl: string | null; reason: string }[]),
  open: null as null | ((seed: { id: string; name?: string | null }) => void),
  clear: vi.fn(),
}));

vi.mock('../lib/AuthContext', () => ({
  useAuth: () => ({ session: { user: { id: 'viewer' }, access_token: 'tok' } }),
}));
vi.mock('../lib/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}));
vi.mock('../lib/similarAfterAccompany', () => ({
  fetchSimilarToSeed: (...args: unknown[]) => mocks.fetchSimilar(...(args as [])),
  clearSimilarAfterAccompany: () => mocks.clear(),
  subscribeSimilarAfterAccompany: (listen: (seed: { id: string; name?: string | null }) => void) => {
    mocks.open = listen;
    return () => { mocks.open = null; };
  },
}));
vi.mock('./PeopleSuggestions', () => ({
  SuggestedPersonCard: (p: { person: { name: string } }) => <li data-person={p.person.name} />,
}));
vi.mock('motion/react', async () => {
  const React = await import('react');
  const strip = ({ initial: _i, animate: _a, exit: _e, transition: _t, ...rest }: Record<string, unknown>) => rest;
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
    motion: {
      div: (props: Record<string, unknown>) => React.createElement('div', strip(props)),
    },
  };
});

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
  mocks.clear.mockReset();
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
  it('keeps the rail closed while fetching so the toast can show alone', async () => {
    let resolve!: (value: { id: string; name: string; avatarUrl: string | null; reason: string }[]) => void;
    mocks.fetchSimilar.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    await mount();
    await act(async () => { mocks.open?.({ id: 'seed-1', name: 'Ana' }); });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.querySelector('.animate-spin')).toBeNull();
    await act(async () => {
      resolve([{ id: 'p1', name: 'Bia', avatarUrl: null, reason: 'same_city' }]);
    });
    await flushFetch();
    expect(document.body.querySelector('[role="dialog"]')).toBeTruthy();
    expect(document.body.querySelector('[data-person="Bia"]')).toBeTruthy();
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

  it('closes when the ignore X is pressed', async () => {
    mocks.fetchSimilar.mockResolvedValueOnce([
      { id: 'p1', name: 'Bia', avatarUrl: null, reason: 'same_city' },
    ]);
    await mount();
    await act(async () => { mocks.open?.({ id: 'seed-1', name: 'Ana' }); });
    await flushFetch();
    expect(document.body.querySelector('[role="dialog"]')).toBeTruthy();
    const ignore = document.body.querySelector('[data-similar-ignore]') as HTMLButtonElement | null;
    expect(ignore).toBeTruthy();
    await act(async () => { ignore?.click(); });
    expect(mocks.clear).toHaveBeenCalled();
    // Motion is mocked to drop exit animation, so close unmounts the dialog immediately.
    await flushFetch();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });
});
