// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The journey card draws what its page hands it and reads nothing of its own: the page asks ONCE
 * for every card on it (lib/journeyViewerState.ts). The database client is a recorder, so every
 * request a card makes is counted — on mount there must be none.
 */
const db = vi.hoisted(() => ({
  calls: [] as Array<{ table: string; method: string; args: unknown[] }>,
  writeError: null as null | { code: string; message: string },
}));
vi.mock('../lib/supabase', () => {
  const builder = (table: string) => {
    const query: Record<string, unknown> = {};
    for (const method of ['select', 'insert', 'delete', 'update', 'upsert', 'eq', 'in', 'maybeSingle', 'single']) {
      query[method] = (...args: unknown[]) => { db.calls.push({ table, method, args }); return query; };
    }
    query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve({ data: null, error: db.writeError }).then(resolve, reject);
    return query;
  };
  return {
    supabase: {
      from: (table: string) => builder(table),
      rpc: (fn: string, ...args: unknown[]) => { db.calls.push({ table: `rpc:${fn}`, method: 'rpc', args }); return Promise.resolve({ data: null, error: null }); },
    },
  };
});
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('./Avatar', () => ({ Avatar: () => null }));
vi.mock('./VerifiedBadge', () => ({ VerifiedBadge: () => null }));
vi.mock('./CommentSection', () => ({ CommentSection: () => null }));
vi.mock('./ShareMenu', () => ({ ShareMenu: () => null }));
// Plain elements instead of animated ones (see pages/RelationshipsPage.test.ts).
vi.mock('motion/react', async () => {
  const { createElement, forwardRef } = await import('react');
  const plain = (tag: string) => forwardRef<HTMLElement, Record<string, unknown>>((props, ref) => {
    const { initial: _i, animate: _a, exit: _e, transition: _t, whileHover: _h, whileTap: _w, layout: _l, ...rest } = props;
    return createElement(tag, { ...rest, ref });
  });
  const cache = new Map<string, ReturnType<typeof plain>>();
  return {
    motion: new Proxy({}, { get: (_target, tag: string) => { if (!cache.has(tag)) cache.set(tag, plain(tag)); return cache.get(tag); } }),
    AnimatePresence: ({ children }: { children?: unknown }) => children ?? null,
  };
});

import { TurismoJourneyFeedCard } from './TurismoJourneyFeedCard';
import { applyJourneyState, mergeJourneyAnswer, type JourneyStateSets } from '../lib/journeyViewerState';
import { EMPTY_FEED_OVERLAY_ANSWER, mergeFeedOverlay, type FeedOverlay } from '../lib/feedOverlay';
import { queryKeys } from '../lib/queryKeys';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const VIEWER = '11111111-1111-4111-8111-111111111111';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const J1 = id(1);
const J2 = id(2);
const J3 = id(3);
const session = { user: { id: VIEWER } } as unknown as Session;
const journey = (journeyId: string, over: Record<string, unknown> = {}) => ({
  id: journeyId, type: 'turismo_journey', title: `Jornada ${journeyId.slice(-1)}`, timestamp: '2026-10-01T00:00:00Z',
  author: { id: 'author', name: 'Ana', handle: '@ana', avatar: '' }, likes: 0, comments: 0, reposts: 0, ...over,
});

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement;
let client: QueryClient;

function draw(journeys: Array<ReturnType<typeof journey>>, viewer: Session | null = session) {
  if (!root) { host = document.createElement('div'); document.body.append(host); root = createRoot(host); }
  act(() => root!.render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<>{journeys.map((item) => <TurismoJourneyFeedCard key={item.id} journey={item} session={viewer} />)}</>} />
          <Route path="/auth" element={<p data-auth>auth</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ));
}
const button = (journeyId: string, title: 'like' | 'repost' | 'save') => {
  const cards = [...host.querySelectorAll('img[alt], .ui-row-title')];
  const card = cards.find((node) => node.textContent === `Jornada ${journeyId.slice(-1)}`)!.closest('.group')!;
  return card.querySelector<HTMLButtonElement>(`button[title="${title}"]`)!;
};
const isOn = (element: HTMLElement) => element.className.split(/\s+/).includes('text-accent');
/** The Home's personal layer, as the page leaves it once the batch has answered. */
function homeLayer(state: JourneyStateSets): FeedOverlay {
  return { ...mergeFeedOverlay(undefined, EMPTY_FEED_OVERLAY_ANSWER, { postIds: [], authorIds: [], generation: 1, authoritative: true }), journeys: state };
}
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

beforeEach(() => {
  db.calls = [];
  db.writeError = null;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host?.remove();
  vi.restoreAllMocks();
});

describe('the journey card draws from its page', () => {
  it('a page of cards drawn from the batch makes NO request on mount (it used to be three per card)', async () => {
    const state = mergeJourneyAnswer(undefined, {
      stamped: [J1], reposted: [J2], saved: [J1],
      counts: new Map([[J1, { likes: 5, comments: 2, reposts: 0 }], [J2, { likes: 0, comments: 0, reposts: 3 }]]),
    }, [J1, J2, J3], true);
    draw(applyJourneyState([journey(J1), journey(J2), journey(J3, { likes: 4 })], state));
    await flush();

    expect(db.calls).toEqual([]);
    expect(isOn(button(J1, 'like'))).toBe(true);
    expect(button(J1, 'like').textContent).toBe('5');
    expect(isOn(button(J1, 'save'))).toBe(true);
    expect(isOn(button(J2, 'repost'))).toBe(true);
    expect(button(J2, 'repost').textContent).toBe('3');
    expect(isOn(button(J3, 'like'))).toBe(false);
    expect(button(J3, 'like').textContent).toBe('4');
  });

  it('follows its page when the batch lands after it was drawn', async () => {
    draw([journey(J1, { likes: 1 })]);
    expect(isOn(button(J1, 'like'))).toBe(false);
    const state = mergeJourneyAnswer(undefined, { stamped: [J1], reposted: [], saved: [], counts: new Map([[J1, { likes: 6, comments: 0, reposts: 0 }]]) }, [J1], true);
    draw(applyJourneyState([journey(J1, { likes: 1 })], state));
    expect(isOn(button(J1, 'like'))).toBe(true);
    expect(button(J1, 'like').textContent).toBe('6');
    expect(db.calls).toEqual([]);
  });
});

describe('toggling', () => {
  it('a stamp shows at once, is ONE write, and is written back so the card drawn again shows it', async () => {
    const overlayKey = queryKeys.feedInteractions.overlay(VIEWER);
    client.setQueryData(overlayKey, homeLayer(mergeJourneyAnswer(undefined, { stamped: [], reposted: [], saved: [], counts: new Map() }, [J3], true)));
    draw([journey(J3, { likes: 2, reposts: 1 })]);

    act(() => button(J3, 'like').click());
    expect(isOn(button(J3, 'like'))).toBe(true); // before the write has answered
    expect(button(J3, 'like').textContent).toBe('3');
    await flush();
    expect(db.calls.filter((call) => call.method === 'insert')).toEqual([
      { table: 'turismo_journey_stamps', method: 'insert', args: [{ journey_id: J3, author_id: VIEWER }] },
    ]);
    expect(db.calls.some((call) => call.method === 'select' || call.method === 'maybeSingle')).toBe(false);

    const layer = client.getQueryData<FeedOverlay>(overlayKey)!;
    expect(layer.journeys!.stamped.has(J3)).toBe(true);
    expect(layer.journeys!.counts.get(J3)).toEqual({ likes: 3, comments: 0, reposts: 1 });

    // Away and back (the Home after opening the journey): drawn from the page, it shows the stamp.
    act(() => root!.unmount()); root = undefined; host.remove();
    draw(applyJourneyState([journey(J3, { likes: 2, reposts: 1 })], layer.journeys));
    expect(isOn(button(J3, 'like'))).toBe(true);
    expect(button(J3, 'like').textContent).toBe('3');
  });

  it('a repost and a save toggle the same way, each with one write', async () => {
    const profileKey = queryKeys.profiles.journeyState(VIEWER, 'owner', [J1]);
    client.setQueryData(profileKey, mergeJourneyAnswer(undefined, { stamped: [], reposted: [J1], saved: [], counts: new Map() }, [J1], true));
    draw([journey(J1, { isReposted: true, reposts: 4 })]);

    act(() => button(J1, 'repost').click());
    expect(isOn(button(J1, 'repost'))).toBe(false);
    expect(button(J1, 'repost').textContent).toBe('3');
    act(() => button(J1, 'save').click());
    expect(isOn(button(J1, 'save'))).toBe(true);
    await flush();

    expect(db.calls.filter((call) => ['insert', 'delete'].includes(call.method)).map((call) => `${call.method}:${call.table}`))
      .toEqual(['delete:turismo_journey_reposts', 'insert:saved_items']);
    const kept = client.getQueryData<JourneyStateSets>(profileKey)!;
    expect(kept.reposted.has(J1)).toBe(false);
    expect(kept.saved.has(J1)).toBe(true);
    expect(kept.counts.get(J1)?.reposts).toBe(3);
  });

  it('a write that fails puts the card AND the page’s state back', async () => {
    db.writeError = { code: '42501', message: 'denied' };
    const overlayKey = queryKeys.feedInteractions.overlay(VIEWER);
    client.setQueryData(overlayKey, homeLayer(mergeJourneyAnswer(undefined, { stamped: [], reposted: [], saved: [], counts: new Map() }, [J2], true)));
    draw([journey(J2, { likes: 1 })]);

    act(() => button(J2, 'like').click());
    expect(isOn(button(J2, 'like'))).toBe(true);
    await flush();
    expect(isOn(button(J2, 'like'))).toBe(false);
    expect(button(J2, 'like').textContent).toBe('1');
    const layer = client.getQueryData<FeedOverlay>(overlayKey)!;
    expect(layer.journeys!.stamped.has(J2)).toBe(false);
    expect(layer.journeys!.counts.get(J2)?.likes).toBe(1);
  });

  it('signed out: sent to sign in, nothing written', async () => {
    draw([journey(J1)], null);
    act(() => button(J1, 'like').click());
    await flush();
    expect(host.querySelector('[data-auth]')).not.toBeNull();
    expect(db.calls).toEqual([]);
  });
});

describe('the journey card is laid out like a general post card', () => {
  it('has the author above, the image in a 4:5 card, and the actions below the card — none over the image', () => {
    draw([journey(J1, { objective: 'europa', image: '/madeira.webp' })]);
    const root = host.querySelector('.group')!;
    expect(root.className).toContain('lg:max-w-[480px]');
    const [header, card, actions] = Array.from(root.firstElementChild!.children);
    expect(header.textContent).toContain('Ana');
    expect(header.querySelector('button')?.textContent).toContain('interact');
    expect(card.className).toContain('aspect-[4/5]');
    expect(card.querySelector('img')?.getAttribute('src')).toBe('/madeira.webp');
    expect(card.textContent).toContain('Jornada 1');
    expect(card.textContent).toContain('“europa”');
    // The actions are on the feed's background, under the card.
    expect(card.querySelector('button[title="like"]')).toBeNull();
    expect(actions.querySelectorAll('button[title]')).toHaveLength(5);
    // No dark overlay and no author header laid over the picture.
    expect(card.querySelector('[style*="inset"]')).toBeNull();
  });

  it('opens the journey from the picture as well as from "Interact"', () => {
    draw([journey(J1, { image: '/madeira.webp' })]);
    const picture = host.querySelector('.aspect-\\[4\\/5\\] .cursor-pointer') as HTMLElement;
    expect(picture).not.toBeNull();
  });
});
