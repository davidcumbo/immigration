/**
 * Tests for the load tooling (scripts/load). Everything runs in-process: the fake Supabase is
 * started on an ephemeral port, nothing touches wrangler, the network or the real database.
 *
 * Run only this file:  npx vitest run scripts/load/load.test.mjs
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPublicKey, verify } from 'node:crypto';
import { isFeedPagePayload } from '../../worker/cache/feed.ts';
import { isHomeSidebarData } from '../../worker/cache/homeSidebar.ts';
import { isProfileViewPayload } from '../../worker/cache/profileView.ts';
import { isPlaybackFact } from '../../worker/cache/playback.ts';
import { parseShortEngagementBody } from '../../worker/events/shortsEngagement.ts';
import { isFeedCard, isPoolPost, isPoolShort, isPoolStory, isRankerSettings, isViewerVector } from '../../worker/feed/leaves.ts';
import { parseDbEvent, verifyDbEventSignature } from '../../worker/events/dbEvents.ts';
import { UUID_V4_RE, deterministicUuid } from './ids.mjs';
import { LOAD_KID, decodeJwtPayload, generateEs256KeyPair, mintToken, publicKeyFromJwk, userSub, verifyToken } from './jwt.mjs';
import { LruCache } from './lru.mjs';
import { parseArgs } from './cli.mjs';
import {
  FEED_RANKER_SETTINGS, FIXTURE_PROFILE_ID, FIXTURE_SHORT_IDS, applyPostgrestQuery, authorForShort, feedPagePayload, feedPoolPosts,
  feedPoolShortsViral, feedPoolStories, feedViewerVector, homeSidebarPayload, profileViewPayload, rpc, unknownFunctionError,
} from './fixtures.mjs';
import { classifyPath, startFakeSupabase } from './fake-supabase.mjs';
import { SCENARIOS, loadScenario } from './scenarios/index.mjs';
import { WEIGHTS, pickScenario } from './scenarios/mixed.mjs';
import { WEIGHTS as AGGREGATOR_WEIGHTS, pickScenario as pickAggregatorScenario } from './scenarios/mixed-aggregator.mjs';
import { classify as classifyEngagement } from './scenarios/shorts-engagement.mjs';
import { classify as classifyHomePage } from './scenarios/home-page.mjs';
import { LOAD_DB_EVENT_SECRET, classify as classifyDbEvent, publishedPostEvent, signEvent } from './scenarios/db-event.mjs';
import {
  buildStep, buildSummary, defaultOutcome, diffCounters, errorRate, evaluateSlo, parseConcurrency, percentile, splitEvenly, summarize,
} from './stats.mjs';
import { ASSUMED_AFTER, DEFAULT_ASSUMPTIONS, DEFAULT_BEFORE, computeModel, costsFromReports, renderModel } from './model.mjs';

const nowSeconds = () => Math.floor(Date.now() / 1000);

// ════════════════════════════════════════════════════════════════════════════════════════════
describe('jwt.mjs — ES256 tokens the Worker accepts', () => {
  const { privateJwk, publicJwk } = generateEs256KeyPair();

  it('mints a compact JWS whose signature verifies with node:crypto against the public JWK (raw r||s, not DER)', () => {
    const token = mintToken({ sub: userSub(7), privateJwk });
    const [header, payload, signature] = token.split('.');
    expect(token.split('.')).toHaveLength(3);
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({ alg: 'ES256', typ: 'JWT', kid: LOAD_KID });
    const sigBytes = Buffer.from(signature, 'base64url');
    expect(sigBytes).toHaveLength(64); // ieee-p1363: 32-byte r + 32-byte s, as JWS requires
    const publicKey = createPublicKey({ key: publicJwk, format: 'jwk' });
    expect(verify('sha256', Buffer.from(`${header}.${payload}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, sigBytes)).toBe(true);
    const claims = decodeJwtPayload(token);
    expect(claims?.sub).toBe(userSub(7));
    expect(claims?.aud).toBe('authenticated');
    expect(typeof claims?.exp).toBe('number');
    expect(/** @type {number} */ (claims?.exp)).toBeGreaterThan(nowSeconds());
  });

  it('publishes a JWKS entry with the fields the Worker filters on and no private scalar', () => {
    expect(publicJwk).toMatchObject({ kty: 'EC', crv: 'P-256', alg: 'ES256', kid: LOAD_KID });
    expect(typeof publicJwk.x).toBe('string');
    expect(typeof publicJwk.y).toBe('string');
    expect(publicJwk.d).toBeUndefined();
    expect(typeof privateJwk.d).toBe('string');
  });

  it('rejects another key, an expired token and a tampered payload', () => {
    const other = generateEs256KeyPair();
    const token = mintToken({ sub: userSub(1), privateJwk });
    expect(verifyToken(token, publicKeyFromJwk(publicJwk)).ok).toBe(true);
    expect(verifyToken(token, publicKeyFromJwk(other.publicJwk))).toEqual({ ok: false, reason: 'signature' });
    const expired = mintToken({ sub: userSub(1), privateJwk, exp: nowSeconds() - 10 });
    expect(verifyToken(expired, publicKeyFromJwk(publicJwk))).toEqual({ ok: false, reason: 'expired' });
    const [h, p, s] = token.split('.');
    const tampered = `${h}.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), sub: userSub(2) })).toString('base64url')}.${s}`;
    expect(verifyToken(tampered, publicKeyFromJwk(publicJwk))).toEqual({ ok: false, reason: 'signature' });
    expect(verifyToken('not-a-jwt', publicKeyFromJwk(publicJwk)).ok).toBe(false);
  });

  it('derives a deterministic, uuid-v4-shaped sub per user number', () => {
    expect(userSub(1)).toMatch(UUID_V4_RE);
    expect(userSub(1)).toBe(userSub(1));
    expect(userSub(1)).not.toBe(userSub(2));
    expect(userSub(4_999_999)).toBe(deterministicUuid('himmih-load:4999999'));
    const distinct = new Set(Array.from({ length: 10_000 }, (_u, n) => userSub(n)));
    expect(distinct.size).toBe(10_000);
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════
describe('fixtures.mjs — shapes the Worker validators accept', () => {
  it('get_cached_feed_page returns the four lists in the sizes the SQL produces', () => {
    const page0 = rpc.get_cached_feed_page({ p_page: 0, p_turismo_cursor: null }, /** @type {any} */ ({}));
    expect(isFeedPagePayload(page0)).toBe(true);
    const payload = /** @type {ReturnType<typeof feedPagePayload>} */ (page0);
    expect(payload.posts).toHaveLength(20);
    expect(payload.turismo).toHaveLength(10);
    expect(payload).not.toHaveProperty('journeys');
    expect(payload.events).toHaveLength(5);
    expect(payload.help).toHaveLength(2);
    for (const post of payload.posts) {
      expect(post.id).toMatch(UUID_V4_RE);
      expect(post.author_id).toMatch(UUID_V4_RE); // stripBlockedFromFeedPage needs candidates for rec_blocked_among
      expect(post.status).toBe('approved');
      expect(post.youtube_url).toBeNull();
    }
    for (const story of payload.turismo) expect(story.user_id).toMatch(UUID_V4_RE);
    const page1 = /** @type {any} */ (rpc.get_cached_feed_page({ p_page: 1 }, /** @type {any} */ ({})));
    expect(page1.posts[0].id).not.toBe(payload.posts[0].id);
    expect(rpc.get_cached_feed_page({ p_page: 0 }, /** @type {any} */ ({}))).toBe(page0); // memoised: no per-request work
  });

  it('the sidebar tables assemble into a payload isHomeSidebarData accepts', () => {
    const sidebar = homeSidebarPayload();
    expect(isHomeSidebarData(sidebar)).toBe(true);
    expect(sidebar.jobs).toEqual([]);
    expect(sidebar.accommodations).toHaveLength(3);
    expect(sidebar.specialists).toHaveLength(3);
    expect(sidebar.blog).toHaveLength(4);
    expect(sidebar.blogNews).toHaveLength(4);
    expect(sidebar.blog.every((row) => row.is_news === false)).toBe(true);
    expect(sidebar.blogNews.every((row) => row.is_news === true)).toBe(true);
    // Projection follows the Worker's select list, so the payload carries no stray columns.
    expect(Object.keys(sidebar.specialists[0]).sort()).toEqual(['business_name', 'categories', 'id', 'is_verified', 'logo_url']);
  });

  it('get_cached_profile_view passes isProfileViewPayload for the fixture profile', () => {
    const view = rpc.get_cached_profile_view({ p_profile_id: FIXTURE_PROFILE_ID }, /** @type {any} */ ({}));
    expect(isProfileViewPayload(view)).toBe(true);
    const payload = /** @type {ReturnType<typeof profileViewPayload>} */ (view);
    expect(payload.profile?.id).toBe(FIXTURE_PROFILE_ID);
    expect(payload.posts).toHaveLength(12);
    expect(payload.postsCount).toBe(12);
    expect(payload.posts.every((post) => post.author_id === FIXTURE_PROFILE_ID)).toBe(true);
    expect(payload.businessProfile).toBeNull();
  });

  it('shorts_playback_facts answers every public id with an author, as the token route expects', () => {
    const rows = /** @type {Array<{ id: string, author_user_id: string }>} */ (rpc.shorts_playback_facts({ p_ids: [...FIXTURE_SHORT_IDS] }, /** @type {any} */ ({})));
    expect(rows.map((r) => r.id)).toEqual([...FIXTURE_SHORT_IDS]);
    for (const row of rows) {
      expect(row.author_user_id).toBe(authorForShort(row.id));
      expect(isPlaybackFact({ playable: true, author: row.author_user_id })).toBe(true);
    }
    expect(rpc.rec_blocked_among({ p_ids: rows.map((r) => r.author_user_id) }, /** @type {any} */ ({}))).toEqual([]);
    expect(rpc.users_are_blocked({}, /** @type {any} */ ({}))).toBe(false);
    expect(rpc.has_pending_compliance({}, /** @type {any} */ ({}))).toBe(false);
  });

  it('shorts_ingest_engagement_batch reports one terminal status per message id (consumer.readResults shape)', () => {
    const ids = [deterministicUuid('m1'), deterministicUuid('m2')];
    const result = /** @type {{ results: Array<{ id: string, status: string }> }} */ (rpc.shorts_ingest_engagement_batch({ p_batch: ids.map((id) => ({ v: 1, kind: 'shorts.engagement', id })) }, /** @type {any} */ ({})));
    expect(result.results).toEqual(ids.map((id) => ({ id, status: 'applied' })));
    expect(rpc.shorts_fold_counter_deltas({ p_limit: 20000 }, /** @type {any} */ ({}))).toEqual({ rows: 0, shorts: 0, rescored: 0, receipts_pruned: 0 });
  });

  it('applies the PostgREST query language the Worker uses: eq filters, select projection, limit', () => {
    const rows = [{ id: 'a', status: 'active', n: 1 }, { id: 'b', status: 'draft', n: 2 }, { id: 'c', status: 'active', n: 3 }];
    const query = new URLSearchParams({ select: 'id,n', status: 'eq.active', order: 'n.desc', limit: '1' });
    expect(applyPostgrestQuery(rows, query)).toEqual([{ id: 'a', n: 1 }]);
    expect(applyPostgrestQuery(rows, new URLSearchParams({ is_news: 'eq.true' }))).toEqual([]);
    expect(applyPostgrestQuery(rows, new URLSearchParams())).toEqual(rows);
  });

  it('the Home aggregator’s leaves pass the Worker’s validators (worker/feed/leaves.ts) and hydrate by id', () => {
    expect(isRankerSettings(FEED_RANKER_SETTINGS)).toBe(true);
    const posts = feedPoolPosts(400);
    expect(posts).toHaveLength(400);
    expect(posts.every(isPoolPost)).toBe(true);
    expect(new Set(posts.map((p) => p.id)).size).toBe(400);
    expect(feedPoolStories(100).every(isPoolStory)).toBe(true);
    expect(feedPoolShortsViral(60).every(isPoolShort)).toBe(true);
    const vector = feedViewerVector(userSub(7));
    expect(isViewerVector(vector)).toBe(true);
    expect(vector.userId).toBe(userSub(7));
    // Hydration answers only ids the pool named, in get_cached_feed_page's row shape.
    const ids = posts.slice(0, 3).map((p) => p.id);
    const cards = /** @type {any[]} */ (rpc.feed_hydrate_posts({ p_ids: [...ids, deterministicUuid('unknown')] }, /** @type {any} */ ({})));
    expect(cards.map((c) => c.id)).toEqual(ids);
    expect(cards.every(isFeedCard)).toBe(true);
    expect(cards[0].author).toBeTruthy();
    // The per-page overlay carries counters for every id asked.
    const overlay = /** @type {any} */ (rpc.feed_page_overlay({ p_post_ids: ids, p_author_ids: [] }, /** @type {any} */ ({})));
    expect(overlay.counts.map((c) => c.id)).toEqual(ids);
    expect(overlay.counts[0].likes_count).toBe(posts[0].likes_count + 1);
    // The vector names the caller, as the Worker insists.
    expect(/** @type {any} */ (rpc.feed_viewer_vector({}, /** @type {any} */ ({ sub: userSub(9) }))).userId).toBe(userSub(9));
  });

  it('words the unknown-function error like PostgREST (PGRST202)', () => {
    const error = unknownFunctionError('nope_fn', ['p_x']);
    expect(error.status).toBe(404);
    expect(error.body).toMatchObject({ code: 'PGRST202', message: 'Could not find the function public.nope_fn(p_x) in the schema cache' });
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════
describe('fake-supabase.mjs — counting, verification, chaos', () => {
  /** @type {Awaited<ReturnType<typeof startFakeSupabase>>} */
  let fake;
  /** @type {string} */
  let token;

  beforeAll(async () => {
    fake = await startFakeSupabase({ port: 0, keyFile: null, quiet: true });
    token = mintToken({ sub: userSub(42), privateJwk: fake.privateJwk });
  });
  afterAll(async () => {
    await fake.close();
  });

  const json = async (path, init = {}) => {
    const response = await fetch(`${fake.url}${path}`, init);
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers };
  };
  const stats = () => json('/__stats').then((r) => r.body);

  it('serves the JWKS the Worker loads: one EC P-256 ES256 key with kid load-1 and no private part', async () => {
    const { status, body } = await json('/auth/v1/.well-known/jwks.json', { headers: { apikey: 'local-anon-key' } });
    expect(status).toBe(200);
    expect(body.keys).toHaveLength(1);
    expect(body.keys[0]).toMatchObject({ kty: 'EC', crv: 'P-256', alg: 'ES256', kid: LOAD_KID });
    expect(body.keys[0].d).toBeUndefined();
    expect(body.keys[0].x).toBe(fake.publicJwk.x);
  });

  it('GET /auth/v1/user confirms a token signed with the key and rejects anything else, counting both', async () => {
    await json('/__reset', { method: 'POST' });
    const ok = await json('/auth/v1/user', { headers: { authorization: `Bearer ${token}`, apikey: 'local-anon-key' } });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ id: userSub(42), aud: 'authenticated', role: 'authenticated' });
    const foreign = mintToken({ sub: userSub(42), privateJwk: generateEs256KeyPair().privateJwk });
    const bad = await json('/auth/v1/user', { headers: { authorization: `Bearer ${foreign}` } });
    expect(bad.status).toBe(401);
    expect(bad.body).toMatchObject({ error_code: 'bad_jwt' });
    const none = await json('/auth/v1/user');
    expect(none.status).toBe(401);
    const s = await stats();
    expect(s.calls['GET auth/user']).toBe(3);
    expect(s.kinds.auth).toBe(3);
    expect(s.auth).toBe(3);
    expect(s.db).toBe(0);
    expect(s.byStatus).toEqual({ 200: 1, 401: 2 });
  });

  it('answers RPCs and table reads from the fixtures and counts each by method and name', async () => {
    await json('/__reset', { method: 'POST' });
    const feed = await json('/rest/v1/rpc/get_cached_feed_page', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, apikey: 'local-anon-key' },
      body: JSON.stringify({ p_page: 1, p_turismo_cursor: null }),
    });
    expect(feed.status).toBe(200);
    expect(isFeedPagePayload(feed.body)).toBe(true);

    const blog = await json(`/rest/v1/blog_posts?${new URLSearchParams({ select: 'id,title,is_news', is_published: 'eq.true', is_news: 'eq.true', order: 'created_at.desc', limit: '4' })}`, {
      headers: { authorization: `Bearer ${token}`, apikey: 'local-anon-key' },
    });
    expect(blog.status).toBe(200);
    expect(blog.body).toHaveLength(4);
    expect(blog.body.every((row) => row.is_news === true && Object.keys(row).length === 3)).toBe(true);

    // The queue consumer calls with the service-role key — an opaque string locally, accepted as that role.
    const ingest = await json('/rest/v1/rpc/shorts_ingest_engagement_batch', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer local-service-role', apikey: 'local-service-role' },
      body: JSON.stringify({ p_batch: [{ v: 1, kind: 'shorts.engagement', id: deterministicUuid('x') }] }),
    });
    expect(ingest.status).toBe(200);
    expect(ingest.body.results[0].status).toBe('applied');

    const write = await json('/rest/v1/direct_messages', { method: 'POST', headers: { 'content-type': 'application/json', Prefer: 'return=minimal', authorization: `Bearer ${token}` }, body: '{}' });
    expect(write.status).toBe(201);

    const s = await stats();
    expect(s.calls['POST rpc/get_cached_feed_page']).toBe(1);
    expect(s.calls['GET table/blog_posts']).toBe(1);
    expect(s.calls['POST rpc/shorts_ingest_engagement_batch']).toBe(1);
    expect(s.calls['POST table/direct_messages']).toBe(1);
    expect(s.byName['rpc/get_cached_feed_page']).toBe(1);
    expect(s.kinds).toEqual({ rpc: 2, table: 2, auth: 0, jwks: 0, unknown: 0 });
    expect(s.db).toBe(4);
    expect(s.total).toBe(4);
  });

  it('answers 404 PGRST202 for an unknown function and PGRST205 for an unknown table, and 401 PGRST301 for an expired user JWT', async () => {
    const fn = await json('/rest/v1/rpc/definitely_not_a_function', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ p_a: 1 }) });
    expect(fn.status).toBe(404);
    expect(fn.body).toMatchObject({ code: 'PGRST202' });
    expect(fn.body.message).toContain('Could not find the function public.definitely_not_a_function(p_a)');
    const table = await json('/rest/v1/no_such_table?select=id', { headers: { authorization: `Bearer ${token}` } });
    expect(table.status).toBe(404);
    expect(table.body).toMatchObject({ code: 'PGRST205' });
    const expired = mintToken({ sub: userSub(42), privateJwk: fake.privateJwk, exp: nowSeconds() - 1 });
    const rejected = await json('/rest/v1/rpc/rec_blocked_among', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${expired}` }, body: '{"p_ids":[]}' });
    expect(rejected.status).toBe(401);
    expect(rejected.body).toMatchObject({ code: 'PGRST301', message: 'JWT expired' });
    const s = await stats();
    expect(s.calls['POST rpc/definitely_not_a_function']).toBe(1);
    expect(s.byStatus['404']).toBeGreaterThanOrEqual(2);
  });

  it('injects latency and errors on /rest and /auth, reports the added latency, and /__reset clears both', async () => {
    await json('/__reset', { method: 'POST' });
    const injected = await json('/__inject', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ latencyMs: 150 }) });
    expect(injected.body).toMatchObject({ latencyMs: 150, errorRate: 0, errorStatus: 503 });
    const startedAt = performance.now();
    const slow = await json('/rest/v1/rpc/session_pulse', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: '{}' });
    expect(performance.now() - startedAt).toBeGreaterThanOrEqual(140);
    expect(slow.status).toBe(200);
    expect(slow.body).toEqual({ unread_messages: false, unread_notifications: false, pending_compliance: false });

    await json('/__inject', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ latencyMs: 0, errorRate: 1, errorStatus: 503 }) });
    const failed = await json('/rest/v1/rpc/session_pulse', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: '{}' });
    expect(failed.status).toBe(503);
    expect(failed.body).toMatchObject({ code: 'PGRST000' });
    const failedAuth = await json('/auth/v1/user', { headers: { authorization: `Bearer ${token}` } });
    expect(failedAuth.status).toBe(503);
    const control = await json('/__health');
    expect(control.status).toBe(200); // control routes are never subject to injection

    let s = await stats();
    expect(s.p50LatencyAdded).toBeGreaterThanOrEqual(0);
    expect(s.byStatus['503']).toBe(2);
    expect(s.calls['POST rpc/session_pulse']).toBe(2);

    await json('/__reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ counters: false }) });
    s = await stats();
    expect(s.total).toBe(3); // counters kept …
    expect(s.injection).toMatchObject({ latencyMs: 0, errorRate: 0 }); // … injection cleared
    await json('/__reset', { method: 'POST' });
    s = await stats();
    expect(s.total).toBe(0);
    expect(s.calls).toEqual({});
  });

  it('a timeout injection never answers: the socket is destroyed after timeoutHoldMs and counted as status 0', async () => {
    await json('/__inject', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ timeoutRate: 1, timeoutHoldMs: 100 }) });
    await expect(fetch(`${fake.url}/rest/v1/rpc/session_pulse`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: '{}' })).rejects.toThrow();
    await json('/__reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ counters: false }) });
    const s = await stats();
    expect(s.byStatus['0']).toBe(1);
  });

  it('classifies paths the way the counters are keyed', () => {
    expect(classifyPath('/rest/v1/rpc/get_cached_feed_page', 'POST')).toEqual({ kind: 'rpc', name: 'rpc/get_cached_feed_page', target: 'get_cached_feed_page' });
    expect(classifyPath('/rest/v1/accommodations', 'GET')).toEqual({ kind: 'table', name: 'table/accommodations', target: 'accommodations' });
    expect(classifyPath('/auth/v1/user', 'GET').kind).toBe('auth');
    expect(classifyPath('/auth/v1/.well-known/jwks.json', 'GET').kind).toBe('jwks');
    expect(classifyPath('/storage/v1/object/x', 'GET').kind).toBe('unknown');
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════
describe('scenarios', () => {
  it('registers the eleven scenarios with a unit and an action each', () => {
    expect(Object.keys(SCENARIOS).sort()).toEqual(['db-event', 'feed-browse', 'home-page', 'home-sidebar', 'login-storm', 'mixed', 'mixed-aggregator', 'profile-view', 'reconnect-storm', 'shorts-engagement', 'shorts-token']);
    for (const scenario of Object.values(SCENARIOS)) {
      expect(typeof scenario.action).toBe('function');
      expect(scenario.unit.perAction).toBeGreaterThanOrEqual(1);
      expect(scenario.description.length).toBeGreaterThan(10);
    }
    expect(SCENARIOS['reconnect-storm'].burst).toBe(true);
    expect(SCENARIOS['shorts-engagement'].settleMs).toBeGreaterThan(5000); // the queue's max_batch_timeout is 5 s
    expect(() => loadScenario('nope')).toThrow(/Unknown scenario "nope"[\s\S]*feed-browse/);
  });

  it('mixed weights sum to 100 and pick by cumulative share', () => {
    expect(WEIGHTS.reduce((sum, w) => sum + w.weight, 0)).toBe(100);
    expect(pickScenario(0).name).toBe('feed-browse');
    expect(pickScenario(0.49).name).toBe('feed-browse');
    expect(pickScenario(0.5).name).toBe('shorts-token');
    expect(pickScenario(0.7).name).toBe('shorts-engagement');
    expect(pickScenario(0.85).name).toBe('home-sidebar');
    expect(pickScenario(0.999).name).toBe('profile-view');
    // The aggregator variant is the same minute with Home served by /api/home/page.
    expect(AGGREGATOR_WEIGHTS.reduce((sum, w) => sum + w.weight, 0)).toBe(100);
    expect(pickAggregatorScenario(0.49).name).toBe('home-page');
    expect(AGGREGATOR_WEIGHTS.slice(1).map((w) => w.scenario.name)).toEqual(WEIGHTS.slice(1).map((w) => w.scenario.name));
  });

  it('home-page opens Home through the aggregator and follows the cursor it was given; AGGREGATOR_OFF is its own outcome', async () => {
    const { ctx, calls } = recordingContext();
    ctx.fetch = async (path, init = {}, opts = {}) => {
      calls.push({ path, init, opts });
      const cursor = calls.length === 1 ? 'eyJ2IjoxfQ' : null;
      return { status: 200, text: '{}', ms: 1, outcome: 'ok', json: () => ({ cursor, page: { posts: [] } }) };
    };
    await SCENARIOS['home-page'].action(/** @type {any} */ (ctx));
    expect(calls.map((c) => c.path)).toEqual(['/api/home/page', '/api/home/page?cursor=eyJ2IjoxfQ']);
    expect(classifyHomePage(404, '{"code":"AGGREGATOR_OFF"}')).toBe('aggregator_off');
    expect(classifyHomePage(503, '{"code":"SERVER_ERROR"}')).toBeNull();
  });

  it('db-event signs the payload exactly as the trigger does, and the Worker’s verifier accepts it', async () => {
    const { ctx, calls } = recordingContext();
    await SCENARIOS['db-event'].action(/** @type {any} */ (ctx));
    expect(calls).toHaveLength(1);
    const { path, init, opts } = calls[0];
    expect(path).toBe('/api/internal/db-event');
    expect(opts.anonymous).toBe(true); // no session: the signature is the caller
    const header = init.headers['x-himmih-signature'];
    expect(await verifyDbEventSignature(LOAD_DB_EVENT_SECRET, header, init.body, nowSeconds())).toBe(true);
    expect(await verifyDbEventSignature('another-secret-of-at-least-32-characters', header, init.body, nowSeconds())).toBe(false);
    const event = parseDbEvent(JSON.parse(init.body));
    expect(event).toMatchObject({ table: 'posts', op: 'INSERT', status: 'approved', author_id: userSub(1) });
    // The reference builders agree with the live shape.
    const body = JSON.stringify(publishedPostEvent(deterministicUuid('p'), userSub(2), '2026-10-07T12:00:00.000Z'));
    expect(await verifyDbEventSignature(LOAD_DB_EVENT_SECRET, signEvent(LOAD_DB_EVENT_SECRET, body, 1_791_396_848_000), body, 1_791_396_848)).toBe(true);
    expect(classifyDbEvent(404, '{"error":"Not found."}')).toBe('webhook_off');
    expect(classifyDbEvent(401, '{"error":"Invalid signature."}')).toBeNull();
  });

  /** A context that records what an action would send instead of sending it. */
  function recordingContext(token = 'user-token') {
    /** @type {Array<{ path: string, init: any, opts: any }>} */
    const calls = [];
    let fresh = 0;
    return {
      calls,
      freshTokens: () => fresh,
      ctx: {
        base: 'http://worker',
        token,
        userId: 1,
        sub: userSub(1),
        random: () => 0.25,
        uuid: () => deterministicUuid('client-id'),
        mintFreshToken: () => `fresh-${(fresh += 1)}`,
        fetch: async (path, init = {}, opts = {}) => {
          calls.push({ path, init, opts });
          return { status: 200, text: '{}', ms: 1, outcome: 'ok', json: () => ({}) };
        },
      },
    };
  }

  it('shorts-engagement sends a batch the Worker parser accepts and classifies PIPELINE_OFF as its own outcome', async () => {
    const { ctx, calls } = recordingContext();
    await SCENARIOS['shorts-engagement'].action(/** @type {any} */ (ctx));
    expect(calls).toHaveLength(1);
    expect(calls[0].path).toBe('/api/events/shorts');
    expect(calls[0].init.method).toBe('POST');
    const parsed = parseShortEngagementBody(calls[0].init.json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.items).toHaveLength(1);
      expect(FIXTURE_SHORT_IDS).toContain(parsed.items[0].short_id);
      expect(parsed.eventCount).toBeGreaterThanOrEqual(3);
    }
    expect(classifyEngagement(202, '{"accepted":true}')).toBe('ok');
    expect(classifyEngagement(404, '{"code":"PIPELINE_OFF"}')).toBe('pipeline_off');
    expect(classifyEngagement(503, '{"code":"QUEUE_UNAVAILABLE"}')).toBe('queue_unavailable');
    expect(classifyEngagement(500, 'boom')).toBeNull();
  });

  it('feed-browse reads two pages, shorts-token sends the 12 fixture ids, login-storm uses a never-seen token', async () => {
    const feed = recordingContext();
    await SCENARIOS['feed-browse'].action(/** @type {any} */ (feed.ctx));
    expect(feed.calls.map((c) => c.path)).toEqual(['/api/feed/page?page=0', '/api/feed/page?page=1']);

    const tokenMint = recordingContext();
    await SCENARIOS['shorts-token'].action(/** @type {any} */ (tokenMint.ctx));
    expect(tokenMint.calls[0].path).toBe('/api/shorts/playback-token');
    expect(tokenMint.calls[0].init.json.short_ids).toHaveLength(12);

    const login = recordingContext();
    await SCENARIOS['login-storm'].action(/** @type {any} */ (login.ctx));
    expect(login.freshTokens()).toBe(1);
    expect(login.calls[0].opts.token).toBe('fresh-1');

    const profile = recordingContext();
    await SCENARIOS['profile-view'].action(/** @type {any} */ (profile.ctx));
    expect(profile.calls[0].path).toBe(`/api/profile/view?id=${FIXTURE_PROFILE_ID}`);
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════
describe('stats.mjs — aggregation and SLO rules', () => {
  it('percentiles use nearest rank; summarize tolerates empty input', () => {
    const values = Array.from({ length: 100 }, (_u, i) => i + 1);
    expect(percentile(values, 50)).toBe(50);
    expect(percentile(values, 95)).toBe(95);
    expect(percentile(values, 99)).toBe(99);
    expect(percentile(values, 100)).toBe(100);
    expect(summarize([])).toEqual({ count: 0, min: 0, mean: 0, p50: 0, p95: 0, p99: 0, max: 0 });
    expect(summarize([30, 10, 20])).toMatchObject({ count: 3, min: 10, max: 30, mean: 20, p50: 20 });
  });

  it('parses concurrency lists, splits users across threads, classifies outcomes', () => {
    expect(parseConcurrency('1,2,4')).toEqual([1, 2, 4]);
    expect(() => parseConcurrency('1,0')).toThrow();
    expect(() => parseConcurrency('a')).toThrow();
    expect(splitEvenly(10, 3)).toEqual([4, 3, 3]);
    expect(splitEvenly(2, 3)).toEqual([1, 1, 0]);
    expect(defaultOutcome(0)).toBe('network_error');
    expect(defaultOutcome(202)).toBe('ok');
    expect(defaultOutcome(429)).toBe('rate_limited');
    expect(defaultOutcome(401)).toBe('unauthorized');
    expect(defaultOutcome(500)).toBe('error');
    expect(errorRate({ ok: 90, pipeline_off: 5, error: 5 }, 100)).toBeCloseTo(0.05);
  });

  it('diffs the fake counters between two reads', () => {
    const before = { calls: { 'POST rpc/a': 2 }, byName: { 'rpc/a': 2 }, kinds: { rpc: 2, table: 0, auth: 1, jwks: 1, unknown: 0 }, db: 2, auth: 1, total: 4, byStatus: { 200: 4 } };
    const after = { calls: { 'POST rpc/a': 5, 'GET table/t': 1 }, byName: { 'rpc/a': 5, 'table/t': 1 }, kinds: { rpc: 5, table: 1, auth: 3, jwks: 1, unknown: 0 }, db: 6, auth: 3, total: 10, byStatus: { 200: 9, 404: 1 } };
    expect(diffCounters(before, after)).toEqual({
      calls: { 'POST rpc/a': 3, 'GET table/t': 1 },
      byName: { 'rpc/a': 3, 'table/t': 1 },
      kinds: { rpc: 3, table: 1, auth: 2, jwks: 0, unknown: 0 },
      db: 4,
      auth: 2,
      total: 6,
      byStatus: { 200: 5, 404: 1 },
    });
  });

  it('builds a step with DB calls per action and per unit, and evaluates the SLO', () => {
    const thread = (requests, actions, latency, byOutcome) => ({
      requests, actions, units: 0,
      latencies: Float64Array.from({ length: requests }, () => latency),
      actionLatencies: Float64Array.from({ length: actions }, () => latency * 2),
      byStatus: { 200: requests }, byOutcome, errorSamples: [], users: Uint32Array.from([1, 2, 3]), tokensMinted: 3,
      firstRequestAt: 1_000, lastResponseAt: 11_000,
    });
    const dbDiff = { calls: {}, byName: { 'rpc/rec_blocked_among': 20, 'rpc/get_cached_feed_page': 2 }, kinds: { rpc: 22, table: 0, auth: 10, jwks: 0, unknown: 0 }, db: 22, auth: 10, total: 32, byStatus: { 200: 32 } };
    const step = buildStep({
      concurrency: 4,
      threads: [thread(10, 5, 20, { ok: 10 }), thread(10, 5, 40, { ok: 8, pipeline_off: 2 })],
      dbDiff,
      unitsPerAction: 2,
      slo: { maxErrorRate: 0.02, maxP95Ms: 3000 },
      nominalDurationMs: 10_000,
    });
    expect(step.requests).toBe(20);
    expect(step.actions).toBe(10);
    expect(step.units).toBe(20);
    expect(step.durationMs).toBe(10_000);
    expect(step.rps).toBeCloseTo(2);
    expect(step.db?.perAction).toBeCloseTo(2.2);
    expect(step.db?.perUnit).toBeCloseTo(1.1);
    expect(step.db?.authPerUnit).toBeCloseTo(0.5);
    expect(step.errorRate).toBe(0); // pipeline_off is not an error
    expect(step.distinctUsers).toBe(3);
    expect(step.latencyMs.p95).toBe(40);
    expect(step.slo).toEqual({ ok: true, violations: [] });

    const bad = evaluateSlo({ requests: 100, errorRate: 0.031, latencyMs: { ...summarize([1]), p95: 3500 } }, { maxErrorRate: 0.02, maxP95Ms: 3000 });
    expect(bad.ok).toBe(false);
    expect(bad.violations).toHaveLength(2);
    expect(bad.violations[0]).toMatch(/error rate 3\.1/);
    expect(bad.violations[1]).toBe('p95 3500 ms > 3000 ms');
    // A p95 a hair over the limit is still a violation, and the message must not read as "3.00 s > 3.00 s".
    const hair = evaluateSlo({ requests: 10, errorRate: 0, latencyMs: { ...summarize([1]), p95: 3000.49 } }, { maxErrorRate: 0.02, maxP95Ms: 3000 });
    expect(hair.violations).toEqual(['p95 3000 ms > 3000 ms']);
  });

  it('summarises per-unit costs over the healthy steps only', () => {
    const healthy = { concurrency: 1, actions: 10, units: 20, rps: 5, slo: { ok: true, violations: [] }, latencyMs: summarize([10]), db: { calls: 20, auth: 10, byName: { 'rpc/x': 20 } } };
    const overloaded = { concurrency: 64, actions: 100, units: 200, rps: 50, slo: { ok: false, violations: ['p95'] }, latencyMs: summarize([5000]), db: { calls: 900, auth: 100, byName: { 'rpc/x': 900 } } };
    const summary = buildSummary(/** @type {any} */ ([healthy, overloaded]), { label: 'feed page', perAction: 2 });
    expect(summary.basedOnHealthyStepsOnly).toBe(true);
    expect(summary.stepsConsidered).toEqual([1]);
    expect(summary.dbCallsPerUnit).toBeCloseTo(1);
    expect(summary.authCallsPerUnit).toBeCloseTo(0.5);
    expect(summary.dbCallsPerAction).toBeCloseTo(2);
    expect(summary.maxHealthyConcurrency).toBe(1);
    expect(summary.dbCallsByNamePerUnit['rpc/x']).toBeCloseTo(1);
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════
describe('model.mjs — the 5M capacity model', () => {
  it('computes the documented defaults exactly', () => {
    const model = computeModel();
    expect(model.sessionsPerDay).toBe(20_000_000);
    expect(model.peakSessionsPerHour).toBe(3_000_000);
    expect(model.sessionsPerSecond).toBeCloseTo(833.333, 2);
    expect(model.tokenMintsPerSession).toBe(1);
    // BEFORE: 7 (Home) + 2×5 (further pages) + 12×1 (Shorts) + 1×1 (mint) + 1×6 (profile) + 1×4 (inbox) = 40 reads / session
    expect(model.perSession.postgresBefore).toBe(40);
    expect(model.peak.pgRpsBefore).toBeCloseTo(33_333.33, 1);
    expect(model.peak.headroomMultipleBefore).toBeCloseTo(133.33, 1);
    // AFTER (assumed fallbacks): edge = 3 + 1 + 12 + 1 + 1 = 18 requests / session
    expect(model.perSession.edgeAfter).toBe(18);
    expect(model.peak.edgeRpsAfter).toBeCloseTo(15_000, 5);
    // PostgREST: 3×1 + 1×0 + 12×0.01 + 1×1 + 1×1 + 1×1 = 6.12; Auth: 3×0.5 + 1 + 12 + 1 + 1 = 16.5
    expect(model.perSession.postgrestAfter).toBeCloseTo(6.12, 6);
    expect(model.perSession.authAfter).toBeCloseTo(16.5, 6);
    expect(model.peak.pgRpsAfter).toBeCloseTo(833.333 * 22.62, 0);
    expect(model.peak.headroomMultipleAfter).toBeCloseTo((833.333 * 22.62) / 250, 1);
    expect(model.peak.reductionFactor).toBeCloseTo(40 / 22.62, 3);
    expect(model.peak.servedWithoutPostgrestShare).toBeCloseTo(1 - 6.12 / 18, 6);
    expect(model.perAction.every((row) => row.source.startsWith('assumed'))).toBe(true);
  });

  it('honours the assumption flags and a known AFTER cost set', () => {
    const after = Object.fromEntries(Object.keys(ASSUMED_AFTER).map((action) => [action, { db: 0.5, auth: 0, source: 'test', latencyMs: null }]));
    const model = computeModel({ assumptions: { activeUsers: 1_000_000, sessionsPerUserPerDay: 2, peakHourShare: 0.36, postgresCeilingRps: 100, includeAuth: false }, after });
    expect(model.sessionsPerSecond).toBeCloseTo(200, 6); // 2M × 0.36 / 3600
    expect(model.perSession.edgeAfter).toBe(18);
    expect(model.perSession.postgrestAfter).toBeCloseTo(9.5, 6); // 19 units × 0.5
    expect(model.perSession.postgresAfter).toBeCloseTo(9.5, 6); // auth excluded
    expect(model.peak.pgRpsAfter).toBeCloseTo(1900, 6);
    expect(model.peak.headroomMultipleAfter).toBeCloseTo(19, 6);
    expect(model.peak.servedWithoutPostgrestShare).toBeCloseTo(1 - 9.5 / 18, 6);
    expect(model.peak.edgeToPostgresRatio).toBeCloseTo(18 / 9.5, 6);
    const custom = computeModel({ before: { homeOpenReads: 10 } });
    expect(custom.perSession.postgresBefore).toBe(43);
    expect(DEFAULT_BEFORE.homeOpenReads).toBe(7);
    expect(DEFAULT_ASSUMPTIONS.activeUsers).toBe(5_000_000);
  });

  it('calibrates from gen.mjs reports and names the source; unrelated scenarios are listed as ignored', () => {
    const report = (scenario, dbCallsPerUnit, authCallsPerUnit) => ({
      scenario,
      summary: { dbCallsPerUnit, authCallsPerUnit, stepsConsidered: [1, 2, 4], basedOnHealthyStepsOnly: true, latencyAtMaxHealthy: { p50: 12, p95: 30 } },
    });
    const { after, ignored } = costsFromReports([
      { file: 'out/feed-browse-1.json', report: report('feed-browse', 1.02, 0.51) },
      { file: 'out/shorts-engagement-1.json', report: report('shorts-engagement', 0.013, 1) },
      { file: 'out/mixed-1.json', report: report('mixed', 1, 1) },
    ]);
    expect(after.feedPage).toMatchObject({ db: 1.02, auth: 0.51, latencyMs: { p50: 12, p95: 30 } });
    expect(after.feedPage.source).toContain('measured: feed-browse-1.json');
    expect(after.shortWatched.db).toBeCloseTo(0.013);
    expect(after.tokenMint.source).toContain('assumed');
    expect(ignored).toHaveLength(1);
    expect(ignored[0]).toContain('mixed');
    const model = computeModel({ after });
    const markdown = renderModel(model, ignored);
    expect(markdown).toContain('NOT a production test');
    expect(markdown).toContain('Headroom needed over the 250 req/s ceiling');
    expect(markdown).toContain('measured: feed-browse-1.json');
    expect(markdown).toContain('Ignored inputs');
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════
describe('cli.mjs and lru.mjs', () => {
  it('parses typed flags, repeatable flags, negation and --flag=value', () => {
    const spec = {
      scenario: { type: 'string', description: '', required: true },
      'step-seconds': { type: 'number', default: 15, description: '' },
      quiet: { type: 'boolean', default: false, description: '' },
      'include-auth': { type: 'boolean', default: true, description: '' },
      results: { type: 'string', default: null, description: '', repeatable: true },
      concurrency: { type: 'list', default: ['1'], description: '' },
    };
    const { values, unknown } = parseArgs(['--scenario', 'mixed', '--step-seconds=5', '--quiet', '--no-include-auth', '--results', 'a.json', '--results', 'b.json', '--concurrency', '1,2,4', '--bogus'], spec);
    expect(values).toEqual({ scenario: 'mixed', stepSeconds: 5, quiet: true, includeAuth: false, results: ['a.json', 'b.json'], concurrency: ['1', '2', '4'] });
    expect(unknown).toEqual(['--bogus']);
    expect(() => parseArgs([], spec)).toThrow(/--scenario is required/);
    expect(() => parseArgs(['--scenario', 'x', '--step-seconds', 'abc'], spec)).toThrow(/must be a number/);
  });

  it('LruCache evicts the least recently used entry past capacity', () => {
    const cache = new LruCache(2);
    cache.set(1, 'a');
    cache.set(2, 'b');
    expect(cache.get(1)).toBe('a'); // 1 is now the most recent
    cache.set(3, 'c'); // evicts 2
    expect(cache.has(2)).toBe(false);
    expect(cache.get(1)).toBe('a');
    expect(cache.get(3)).toBe('c');
    expect(cache.size).toBe(2);
    expect(cache.hits).toBe(3);
    expect(() => new LruCache(0)).toThrow(RangeError);
  });
});

describe('networkProfiles.mjs — 3G/4G injection for capacity-100k', () => {
  it('resolves 3g/4g/unmetered and merges with explicit inject', async () => {
    const { resolveNetworkProfile, mergeInjection } = await import('./networkProfiles.mjs');
    expect(resolveNetworkProfile('3g')).toMatchObject({ latencyMs: 300, errorRate: 0.02 });
    expect(resolveNetworkProfile('4g')).toMatchObject({ latencyMs: 120 });
    expect(resolveNetworkProfile('unmetered')).toBeNull();
    expect(() => resolveNetworkProfile('5g')).toThrow(/Unknown --network/);
    expect(mergeInjection({ errorRate: 0.1 }, resolveNetworkProfile('3g'))).toMatchObject({
      latencyMs: 300,
      errorRate: 0.1,
    });
  });
});
