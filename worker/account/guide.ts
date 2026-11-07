/**
 * GET and PUT /api/account/guide — where the signed-in member is in the first-visit guide
 * (docs/guia-primeira-vez.md; src/guide/ draws it).
 *
 * The database functions of migration 20261107180000 run AS THE MEMBER, so the rows read and
 * written are always the caller's, and a finished chapter can never be reopened by a request.
 *
 * 404 GUIDE_OFF while the functions are not there (the migration unapplied): the app then shows no
 * bubble at all. Answers are never cached.
 */

export const GUIDE_ROUTE = '/api/account/guide';
export const GUIDE_BODY_MAX_BYTES = 512;
/**
 * The social app's chapters only (src/guide/core.ts SOCIAL_GUIDE_CHAPTERS): this route serves immitrip.com.
 * HIMMIH Ads and Business reach their own chapters through their gateways (ads_guide_*, business_guide_*).
 */
export const GUIDE_CHAPTERS = [
  'feed', 'menu', 'journey', 'interview', 'read_aloud', 'community', 'country_community', 'communities', 'groups', 'group', 'relationships',
  'jobs', 'talent', 'specialists', 'services', 'market', 'events', 'event_create', 'shorts', 'pins', 'turismo', 'accessibility',
] as const;
export type GuideChapter = (typeof GUIDE_CHAPTERS)[number];
export const GUIDE_MAX_STEP = 20;
// A chapter writes once per step it passes (seven in the longest): generous, but a loop cannot run away.
const PER_ACCOUNT_PER_MINUTE = 40;

export interface GuideProgress {
  enabled: boolean;
  chapters: Partial<Record<GuideChapter, { step: number; done: boolean }>>;
}

export interface GuideDeps {
  getBearerToken(request: Request): string | null;
  getUserId(token: string): Promise<string | null>;
  readBoundedJson(request: Request, maxBytes: number): Promise<unknown>;
  allowRateLimit(key: string, kind: string, windowSeconds: number, max: number): Promise<boolean>;
  callUserRpc(fn: string, args: Record<string, unknown>, token: string): Promise<{ ok: boolean; status: number; data: unknown }>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
}

export function isGuideChapter(value: unknown): value is GuideChapter {
  return typeof value === 'string' && (GUIDE_CHAPTERS as readonly string[]).includes(value);
}

function isStep(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= GUIDE_MAX_STEP;
}

/** A write the member asked for, exactly: {chapter, step, done}; null for anything else. */
export function parseGuideWrite(value: unknown): { chapter: GuideChapter; step: number; done: boolean } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { chapter, step, done } = value as { chapter?: unknown; step?: unknown; done?: unknown };
  if (!isGuideChapter(chapter) || !isStep(step) || typeof done !== 'boolean') return null;
  return { chapter, step, done };
}

/** The database's answer, checked field by field; an unknown chapter name is dropped, not trusted. */
export function parseGuideProgress(value: unknown): GuideProgress | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { enabled, chapters } = value as { enabled?: unknown; chapters?: unknown };
  if (typeof enabled !== 'boolean' || !chapters || typeof chapters !== 'object' || Array.isArray(chapters)) return null;
  const out: GuideProgress['chapters'] = {};
  for (const [name, row] of Object.entries(chapters as Record<string, unknown>)) {
    if (!isGuideChapter(name) || !row || typeof row !== 'object') continue;
    const { step, done } = row as { step?: unknown; done?: unknown };
    if (!isStep(step) || typeof done !== 'boolean') return null;
    out[name] = { step, done };
  }
  return { enabled, chapters: out };
}

function functionMissing(result: { status: number; data: unknown }): boolean {
  const code = (result.data as { code?: unknown } | null)?.code;
  return result.status === 404 || code === 'PGRST202';
}

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function handleGuide(request: Request, deps: GuideDeps): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'PUT') {
    return deps.json({ error: 'Method not allowed.' }, 405, { Allow: 'GET, PUT' });
  }
  const token = deps.getBearerToken(request);
  if (!token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  const userId = await deps.getUserId(token);
  if (!userId) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  if (!(await deps.allowRateLimit(userId, 'first_visit_guide', 60, PER_ACCOUNT_PER_MINUTE))) {
    return deps.json({ error: 'Too many requests.', code: 'RATE_LIMITED' }, 429, { 'Retry-After': '60' });
  }

  let result: { ok: boolean; status: number; data: unknown };
  if (request.method === 'PUT') {
    let body: unknown;
    try {
      body = await deps.readBoundedJson(request, GUIDE_BODY_MAX_BYTES);
    } catch (error) {
      const tooLarge = error instanceof RangeError;
      return deps.json({ error: tooLarge ? 'Request body too large.' : 'Invalid request body.' }, tooLarge ? 413 : 400);
    }
    const wanted = parseGuideWrite(body);
    if (!wanted) return deps.json({ error: 'Invalid guide step.', code: 'INVALID_GUIDE_STEP' }, 400);
    result = await deps.callUserRpc('first_visit_guide_set', { p_chapter: wanted.chapter, p_step: wanted.step, p_done: wanted.done }, token);
  } else {
    result = await deps.callUserRpc('first_visit_guide_get', {}, token);
  }

  if (functionMissing(result)) return deps.json({ error: 'Not found.', code: 'GUIDE_OFF' }, 404, NO_STORE);
  const progress = result.ok ? parseGuideProgress(result.data) : null;
  if (!progress) return deps.json({ error: 'Guide unavailable.', code: 'GUIDE_UNAVAILABLE' }, 503, { 'Retry-After': '60' });
  return deps.json({ ok: true, guide: progress }, 200, NO_STORE);
}
