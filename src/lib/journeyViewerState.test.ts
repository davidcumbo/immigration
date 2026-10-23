import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * The journey cards' state, a page at a time (lib/journeyViewerState.ts). The fake database
 * below answers like the SQL does: only for the ids it is asked about, and only the CALLER's rows
 * (journey_viewer_state reads auth.uid(); the table fallback filters on the viewer and RLS).
 */
const VIEWER = '11111111-1111-4111-8111-111111111111';
const SOMEONE_ELSE = '22222222-2222-4222-8222-222222222222';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const J1 = id(1);
const J2 = id(2);
const J3 = id(3);

const db = vi.hoisted(() => ({
  rows: {
    turismo_journey_stamps: [] as Array<Record<string, unknown>>,
    turismo_journey_reposts: [] as Array<Record<string, unknown>>,
    saved_items: [] as Array<Record<string, unknown>>,
  } as Record<string, Array<Record<string, unknown>>>,
  counts: {} as Record<string, [number, number, number]>,
  rpcError: null as null | { code: string; message: string },
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  fromCalls: [] as Array<{ table: string; filters: Array<[string, string, unknown]> }>,
}));

vi.mock('./supabase', () => {
  const tableQuery = (table: string) => {
    const call = { table, filters: [] as Array<[string, string, unknown]> };
    db.fromCalls.push(call);
    const matches = (row: Record<string, unknown>) => call.filters.every(([op, column, value]) =>
      op === 'eq' ? row[column] === value : (value as unknown[]).includes(row[column]));
    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: (column: string, value: unknown) => { call.filters.push(['eq', column, value]); return builder; },
      in: (column: string, values: unknown[]) => { call.filters.push(['in', column, values]); return builder; },
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
        Promise.resolve({ data: (db.rows[table] ?? []).filter(matches).map((row) => ({ journey_id: row.journey_id })), error: null }).then(resolve, reject),
    };
    return builder;
  };
  return {
    supabase: {
      from: (table: string) => tableQuery(table),
      rpc: async (fn: string, args: Record<string, unknown>) => {
        db.rpcCalls.push({ fn, args });
        if (db.rpcError) return { data: null, error: db.rpcError };
        // journey_viewer_state, as the SQL answers it for auth.uid() = VIEWER.
        const asked = args.p_ids as string[];
        const mine = (table: string, viewerColumn: string) => (db.rows[table] ?? [])
          .filter((row) => row[viewerColumn] === VIEWER && asked.includes(row.journey_id as string) && (table !== 'saved_items' || row.item_type === 'journey'))
          .map((row) => row.journey_id);
        return {
          data: {
            stamped: mine('turismo_journey_stamps', 'author_id'),
            reposted: mine('turismo_journey_reposts', 'author_id'),
            saved: mine('saved_items', 'user_id'),
            counts: asked.filter((journeyId) => db.counts[journeyId]).map((journeyId) => ({
              id: journeyId, likes_count: db.counts[journeyId][0], comments_count: db.counts[journeyId][1], reposts_count: db.counts[journeyId][2],
            })),
          },
          error: null,
        };
      },
    },
  };
});

import {
  JOURNEY_STATE_BATCH_MAX,
  applyJourneyState,
  fetchJourneyViewerState,
  journeyViewerStateQueryOptions,
  mergeJourneyAnswer,
  parseJourneyViewerState,
  resetJourneyViewerStateForTests,
  uncoveredJourneyIds,
  withJourneyAnswer,
  writeJourneyState,
  type JourneyStateSets,
} from './journeyViewerState';
import { EMPTY_FEED_OVERLAY_ANSWER, mergeFeedOverlay, type FeedOverlay } from './feedOverlay';
import { queryKeys } from './queryKeys';

beforeEach(() => {
  resetJourneyViewerStateForTests();
  db.rows.turismo_journey_stamps = [
    { journey_id: J1, author_id: SOMEONE_ELSE }, // someone else's stamp: never the viewer's
    { journey_id: J2, author_id: VIEWER },
  ];
  db.rows.turismo_journey_reposts = [{ journey_id: J1, author_id: VIEWER }, { journey_id: J3, author_id: SOMEONE_ELSE }];
  db.rows.saved_items = [{ journey_id: J3, user_id: VIEWER, item_type: 'journey' }, { journey_id: J2, user_id: SOMEONE_ELSE, item_type: 'journey' }];
  db.counts = { [J1]: [4, 1, 2], [J2]: [7, 0, 0] };
  db.rpcError = null;
  db.rpcCalls = [];
  db.fromCalls = [];
});
afterEach(() => resetJourneyViewerStateForTests());

describe('fetchJourneyViewerState — one request for a page of journey cards', () => {
  it('asks ONCE for the whole page (uuids only, each once) and sends no viewer id: the function answers for the caller', async () => {
    const answer = await fetchJourneyViewerState(VIEWER, [J1, J2, J3, J1, 'not-a-uuid']);
    expect(db.rpcCalls).toEqual([{ fn: 'journey_viewer_state', args: { p_ids: [J1, J2, J3] } }]);
    expect(db.fromCalls).toEqual([]);
    expect(JSON.stringify(db.rpcCalls)).not.toContain(VIEWER);
    expect(answer).toEqual({
      stamped: [J2],
      reposted: [J1],
      saved: [J3],
      counts: new Map([[J1, { likes: 4, comments: 1, reposts: 2 }], [J2, { likes: 7, comments: 0, reposts: 0 }]]),
    });
  });

  it('answers per id, and only the viewer’s: someone else’s stamp or save never reads as the viewer’s', async () => {
    const answer = await fetchJourneyViewerState(VIEWER, [J1]);
    expect(answer.stamped).toEqual([]); // J1 is stamped — by someone else
    expect(answer.reposted).toEqual([J1]);
    expect(answer.saved).toEqual([]);
  });

  it('a list longer than the SQL accepts is split, never cut: one call per hundred', async () => {
    const many = Array.from({ length: 250 }, (_, i) => id(1000 + i));
    await fetchJourneyViewerState(VIEWER, many);
    expect(db.rpcCalls.map((call) => (call.args.p_ids as string[]).length)).toEqual([JOURNEY_STATE_BATCH_MAX, JOURNEY_STATE_BATCH_MAX, 50]);
    expect(db.rpcCalls.flatMap((call) => call.args.p_ids as string[])).toEqual(many);
  });

  it('nothing to ask about: no request at all', async () => {
    expect(await fetchJourneyViewerState(VIEWER, ['x', ''])).toEqual({ stamped: [], reposted: [], saved: [], counts: new Map() });
    expect(db.rpcCalls).toEqual([]);
    expect(db.fromCalls).toEqual([]);
  });

  it('before the migration (PGRST202): the three tables, ONCE for the page, filtered to the viewer — and the function is not asked again', async () => {
    db.rpcError = { code: 'PGRST202', message: 'Could not find the function public.journey_viewer_state' };
    const answer = await fetchJourneyViewerState(VIEWER, [J1, J2, J3]);
    expect(db.fromCalls.map((call) => call.table)).toEqual(['turismo_journey_stamps', 'turismo_journey_reposts', 'saved_items']);
    expect(db.fromCalls[0].filters).toEqual([['eq', 'author_id', VIEWER], ['in', 'journey_id', [J1, J2, J3]]]);
    expect(db.fromCalls[1].filters).toEqual([['eq', 'author_id', VIEWER], ['in', 'journey_id', [J1, J2, J3]]]);
    expect(db.fromCalls[2].filters).toEqual([['eq', 'user_id', VIEWER], ['eq', 'item_type', 'journey'], ['in', 'journey_id', [J1, J2, J3]]]);
    expect(answer).toEqual({ stamped: [J2], reposted: [J1], saved: [J3], counts: new Map() });

    await fetchJourneyViewerState(VIEWER, [J1]);
    expect(db.rpcCalls).toHaveLength(1); // remembered: the next page goes straight to the tables
    expect(db.fromCalls).toHaveLength(6);
  });

  it('a failure that is not "the function is missing" throws — it is not retried three times over', async () => {
    db.rpcError = { code: '57014', message: 'canceling statement due to statement timeout' };
    await expect(fetchJourneyViewerState(VIEWER, [J1])).rejects.toThrow('statement timeout');
    expect(db.fromCalls).toEqual([]);
  });
});

describe('parseJourneyViewerState — read positively', () => {
  const ok = { stamped: [J1], reposted: [], saved: [], counts: [{ id: J1, likes_count: 1, comments_count: 0, reposts_count: 0 }] };

  it('keeps an answer to the ids asked about', () => {
    expect(parseJourneyViewerState({ ...ok, stamped: [J1, J3] }, [J1, J2]).stamped).toEqual([J1]);
    expect(parseJourneyViewerState({ ...ok, counts: [...ok.counts, { id: J3, likes_count: 9, comments_count: 9, reposts_count: 9 }] }, [J1]).counts)
      .toEqual(new Map([[J1, { likes: 1, comments: 0, reposts: 0 }]]));
  });

  it('counters are optional (the table fallback, the aggregator) but never malformed', () => {
    expect(parseJourneyViewerState({ stamped: [], reposted: [], saved: [] }, [J1]).counts.size).toBe(0);
  });

  const MALFORMED: Array<[string, unknown]> = [
    ['null', null], ['a list', []], ['a string', 'stamped'], ['an empty object', {}],
    ['stamped missing', { reposted: [], saved: [] }],
    ['stamped not a list', { ...ok, stamped: J1 }],
    ['a list with a number', { ...ok, saved: [1] }],
    ['counts not a list', { ...ok, counts: {} }],
    ['a counter that is not a number', { ...ok, counts: [{ id: J1, likes_count: '1', comments_count: 0, reposts_count: 0 }] }],
    ['a negative counter', { ...ok, counts: [{ id: J1, likes_count: -1, comments_count: 0, reposts_count: 0 }] }],
    ['a counter without an id', { ...ok, counts: [{ likes_count: 1, comments_count: 0, reposts_count: 0 }] }],
  ];
  for (const [label, payload] of MALFORMED) {
    it(`refuses ${label} — a malformed answer must never read as "stamped nothing"`, () => {
      expect(() => parseJourneyViewerState(payload, [J1])).toThrow();
    });
  }
});

describe('what a page keeps', () => {
  const answer = (over: Partial<{ stamped: string[]; reposted: string[]; saved: string[] }> = {}, counts: Array<[string, number]> = []) => ({
    stamped: [], reposted: [], saved: [], ...over,
    counts: new Map(counts.map(([journeyId, likes]) => [journeyId, { likes, comments: 0, reposts: 0 }])),
  });

  it('an authoritative answer is the whole truth about the ids asked: a stamp undone elsewhere goes out', () => {
    const first = mergeJourneyAnswer(undefined, answer({ stamped: [J1, J2] }, [[J1, 3]]), [J1, J2], true);
    const again = mergeJourneyAnswer(first, answer({ stamped: [J2] }), [J1, J2], true);
    expect([...again.stamped]).toEqual([J2]);
    expect(again.counts.has(J1)).toBe(false); // counters it did not carry fall back to the page's rows
  });

  it('a later page adds what is new and keeps the rest', () => {
    const first = mergeJourneyAnswer(undefined, answer({ stamped: [J1] }), [J1], true);
    const next = mergeJourneyAnswer(first, answer({ saved: [J3] }), [J3], false);
    expect([...next.stamped]).toEqual([J1]);
    expect([...next.saved]).toEqual([J3]);
    expect(uncoveredJourneyIds(next, [J1, J2, J3])).toEqual([J2]);
  });

  it('cards are drawn from the batch: flags and live counters onto covered journeys only, the same object when nothing changed', () => {
    const state = mergeJourneyAnswer(undefined, answer({ stamped: [J1], saved: [J2] }, [[J1, 5]]), [J1, J2], true);
    const post = { id: J1, type: 'post', likes: 0 };
    const items = [
      { id: J1, type: 'turismo_journey', likes: 1, comments: 2, reposts: 0 },
      { id: J2, type: 'turismo_journey', likes: 0, comments: 0, reposts: 0 },
      { id: J3, type: 'turismo_journey', likes: 8 }, // not covered: as the page carried it
      post,
    ];
    const drawn = applyJourneyState(items, state);
    expect(drawn[0]).toEqual({ id: J1, type: 'turismo_journey', likes: 5, comments: 0, reposts: 0, isStamped: true, isReposted: false, isSaved: false });
    expect(drawn[1]).toMatchObject({ isStamped: false, isSaved: true, likes: 0 });
    expect(drawn[2]).toBe(items[2]);
    expect(drawn[3]).toBe(post);
    const redrawn = applyJourneyState(drawn, state);
    redrawn.forEach((item, index) => expect(item).toBe(drawn[index]));
  });
});

describe('the Home keeps journeys in its personal layer', () => {
  const ask = { postIds: ['p1'], authorIds: ['u1'], generation: 1, authoritative: true };
  const journeys = { stamped: [J1], reposted: [], saved: [], counts: new Map() };

  it('folds into a layer that exists, and a post answer afterwards keeps it', () => {
    const layer = mergeFeedOverlay(undefined, { ...EMPTY_FEED_OVERLAY_ANSWER, stamped: ['p1'] }, ask);
    const withJourneys = withJourneyAnswer(layer, journeys, [J1], true)!;
    expect([...withJourneys.stamped]).toEqual(['p1']); // the posts' own state is untouched
    expect([...withJourneys.journeys!.stamped]).toEqual([J1]);
    const later = mergeFeedOverlay(withJourneys, { ...EMPTY_FEED_OVERLAY_ANSWER, saved: ['p2'] }, { ...ask, postIds: ['p2'], authoritative: false });
    expect([...later.journeys!.stamped]).toEqual([J1]);
  });

  it('never creates the layer on its own: a failed post answer must still read as "no personal layer" (the recovery asks again)', () => {
    expect(withJourneyAnswer(undefined, journeys, [J1], true)).toBeUndefined();
  });
});

describe('writeJourneyState — a toggle written back to the page', () => {
  const covered = (ids: string[], stamped: string[] = []): JourneyStateSets =>
    mergeJourneyAnswer(undefined, { stamped, reposted: [], saved: [], counts: new Map() }, ids, true);

  it('updates the Home layer and every profile list of THIS viewer that covers the journey — nothing else', () => {
    const client = new QueryClient();
    const overlayKey = queryKeys.feedInteractions.overlay(VIEWER);
    const homeLayer: FeedOverlay = { ...mergeFeedOverlay(undefined, EMPTY_FEED_OVERLAY_ANSWER, { postIds: [], authorIds: [], generation: 1, authoritative: true }), journeys: covered([J1]) };
    client.setQueryData(overlayKey, homeLayer);
    const profileKey = queryKeys.profiles.journeyState(VIEWER, 'owner-a', [J1, J2]);
    const unrelatedKey = queryKeys.profiles.journeyState(VIEWER, 'owner-b', [J3]);
    const otherViewerKey = queryKeys.profiles.journeyState(SOMEONE_ELSE, 'owner-a', [J1, J2]);
    client.setQueryData(profileKey, covered([J1, J2]));
    client.setQueryData(unrelatedKey, covered([J3]));
    client.setQueryData(otherViewerKey, covered([J1, J2]));

    writeJourneyState(client, VIEWER, J1, { stamped: true, counts: { likes: 5, comments: 0, reposts: 1 } });

    const home = client.getQueryData<FeedOverlay>(overlayKey)!;
    expect([...home.journeys!.stamped]).toEqual([J1]);
    expect(home.journeys!.counts.get(J1)).toEqual({ likes: 5, comments: 0, reposts: 1 });
    expect([...client.getQueryData<JourneyStateSets>(profileKey)!.stamped]).toEqual([J1]);
    expect(client.getQueryData<JourneyStateSets>(unrelatedKey)!.covered.has(J1)).toBe(false); // nothing invented
    expect([...client.getQueryData<JourneyStateSets>(otherViewerKey)!.stamped]).toEqual([]); // another account's list

    writeJourneyState(client, VIEWER, J1, { stamped: false, counts: { likes: 4, comments: 0, reposts: 1 } }); // the rollback
    expect([...client.getQueryData<FeedOverlay>(overlayKey)!.journeys!.stamped]).toEqual([]);
    expect(client.getQueryData<FeedOverlay>(overlayKey)!.journeys!.counts.get(J1)?.likes).toBe(4);
  });

  it('signed out, or nothing held: writes nothing', () => {
    const client = new QueryClient();
    writeJourneyState(client, null, J1, { stamped: true });
    writeJourneyState(client, VIEWER, J1, { stamped: true });
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });
});

describe('the profile list asks once', () => {
  it('is keyed by viewer, profile and ids, enabled only with a viewer and something to ask about', async () => {
    const options = journeyViewerStateQueryOptions(VIEWER, 'owner-a', [J2, J1, 'bad']);
    expect(options.queryKey).toEqual(queryKeys.profiles.journeyState(VIEWER, 'owner-a', [J2, J1]));
    expect(options.enabled).toBe(true);
    expect(journeyViewerStateQueryOptions(null, 'owner-a', [J1]).enabled).toBe(false);
    expect(journeyViewerStateQueryOptions(VIEWER, 'owner-a', []).enabled).toBe(false);
    const state = await options.queryFn();
    expect(db.rpcCalls).toHaveLength(1);
    expect([...state.covered]).toEqual([J2, J1]);
    expect([...state.stamped]).toEqual([J2]);
  });
});

describe('the pages use it', () => {
  const HOME = readSource('src/hooks/useHomeFeed.ts');
  const PROFILE = readSource('src/pages/ProfilePage.tsx');
  const CARD = readSource('src/components/TurismoJourneyFeedCard.tsx');

  it('the Home takes the aggregator’s answer, or asks once per page, and draws the cards from it', () => {
    expect(HOME).toContain('const journeyAnswer = journeyAnswerOf(aggregated, ids.journeyIds);');
    expect(HOME).toContain('attachJourneyState(journeyAsk, authoritative, request)');
    expect(HOME).toContain('applyJourneyState(mergeFeedInteractions(composed, overlay ?? undefined), overlay?.journeys)');
  });

  it('a profile asks once for its list, and only with the journey tab on screen', () => {
    expect(PROFILE).toContain('journeyViewerStateQueryOptions(');
    // shownTab: the remembered or deep-linked tab when this profile has it, else the default.
    expect(PROFILE).toContain("enabled: journeyStateQuery.enabled && shownTab === 'journey',");
    expect(PROFILE).toContain('journeysWithState.map((journey: any) => (');
  });

  it('the card reads nothing of its own: only its three writes per table remain', () => {
    expect(CARD).not.toMatch(/\.select\(/);
    expect(CARD).not.toContain("from('turismo_journeys')");
    for (const table of ['turismo_journey_stamps', 'turismo_journey_reposts', 'saved_items']) {
      const uses = CARD.match(new RegExp(`from\\('${table}'\\)\\.(\\w+)`, 'g')) ?? [];
      expect(uses.map((use) => use.split(').')[1]).sort(), table).toEqual(['delete', 'insert']);
    }
  });
});
