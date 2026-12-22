import { readBoundedJson } from '../realtime/body';

// Under /api/trust/, not /api/console/. The console Worker answers 404 for every
// other /api/console/ path and forwards /api/ to the platform API.
export const TRUST_BOARD_ROUTE = '/api/trust/staff-board';
export const TRUST_STRIKE_ROUTE = '/api/trust/staff-strike';
export const TRUST_APPEAL_DECIDE_ROUTE = '/api/trust/staff-appeal';
export const TRUST_SHADOWBAN_ROUTE = '/api/trust/staff-shadowban';
export const TRUST_UNFREEZE_ROUTE = '/api/trust/staff-unfreeze';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface TrustStaffDeps {
  getBearerToken(request: Request): string | null;
  getUserId(token: string): Promise<string | null>;
  allowRateLimit(key: string, kind: string, windowSeconds: number, max: number): Promise<boolean>;
  callUserRpc(fn: string, args: Record<string, unknown>, token: string): Promise<{ ok: boolean; status: number; data: unknown }>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
  /** Best-effort Redis mirror. Postgres remains the enforcement. */
  mirrorReach?(contentId: string, reach: number): Promise<void>;
  /** Drop the member's cached standing so a strike or an accepted appeal applies on the next request. */
  forgetStanding?(userId: string): Promise<void>;
}

async function staffSession(request: Request, deps: TrustStaffDeps): Promise<{ token: string; userId: string } | Response> {
  const token = deps.getBearerToken(request);
  if (!token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  const userId = await deps.getUserId(token);
  if (!userId) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  if (!(await deps.allowRateLimit(userId, 'trust_staff', 60, 60))) {
    return deps.json({ error: 'Too many requests.', code: 'RATE_LIMITED' }, 429, { 'Retry-After': '60' });
  }
  return { token, userId };
}

export async function handleTrustBoard(request: Request, deps: TrustStaffDeps): Promise<Response> {
  if (request.method !== 'GET') return deps.json({ error: 'Method not allowed.' }, 405, { Allow: 'GET' });
  const session = await staffSession(request, deps);
  if (session instanceof Response) return session;
  const result = await deps.callUserRpc('trust_staff_board', {}, session.token);
  if (!result.ok) return deps.json({ error: 'Forbidden.', code: 'FORBIDDEN' }, result.status === 403 ? 403 : 502);
  return deps.json(result.data ?? { queue: [], appeals: [], frozen_topics: [] });
}

export async function handleTrustStrike(request: Request, deps: TrustStaffDeps): Promise<Response> {
  if (request.method !== 'POST') return deps.json({ error: 'Method not allowed.' }, 405, { Allow: 'POST' });
  const session = await staffSession(request, deps);
  if (session instanceof Response) return session;
  const parsed = await readBoundedJson(request, 1024);
  if (!parsed || typeof parsed !== 'object') return deps.json({ error: 'Invalid request body.', code: 'INVALID_INPUT' }, 400);
  const body = parsed as Record<string, unknown>;
  const userId = typeof body.userId === 'string' ? body.userId : '';
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!UUID_RE.test(userId) || reason.length < 1 || reason.length > 500) {
    return deps.json({ error: 'A strike needs an account and a reason.', code: 'INVALID_INPUT' }, 422);
  }
  const result = await deps.callUserRpc('trust_apply_strike', { p_user_id: userId, p_reason: reason }, session.token);
  if (!result.ok) return deps.json({ error: 'The strike could not be recorded.', code: 'STRIKE_FAILED' }, result.status >= 400 ? result.status : 502);
  if (deps.forgetStanding) await deps.forgetStanding(userId).catch(() => undefined);
  return deps.json(result.data ?? { ok: true });
}

export async function handleTrustAppealDecide(request: Request, deps: TrustStaffDeps): Promise<Response> {
  if (request.method !== 'POST') return deps.json({ error: 'Method not allowed.' }, 405, { Allow: 'POST' });
  const session = await staffSession(request, deps);
  if (session instanceof Response) return session;
  const parsed = await readBoundedJson(request, 1024);
  if (!parsed || typeof parsed !== 'object') return deps.json({ error: 'Invalid request body.', code: 'INVALID_INPUT' }, 400);
  const body = parsed as Record<string, unknown>;
  const userId = typeof body.userId === 'string' ? body.userId : '';
  const accept = body.accept === true;
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (!UUID_RE.test(userId) || typeof body.accept !== 'boolean') {
    return deps.json({ error: 'Choose an appeal.', code: 'INVALID_INPUT' }, 422);
  }
  const result = await deps.callUserRpc('trust_decide_appeal', {
    p_user_id: userId,
    p_accept: accept,
    p_note: note || null,
  }, session.token);
  if (!result.ok) return deps.json({ error: 'The appeal could not be decided.', code: 'APPEAL_FAILED' }, result.status >= 400 ? result.status : 502);
  if (accept && deps.forgetStanding) await deps.forgetStanding(userId).catch(() => undefined);
  return deps.json(result.data ?? { ok: true });
}

export async function handleTrustShadowban(request: Request, deps: TrustStaffDeps): Promise<Response> {
  if (request.method !== 'POST') return deps.json({ error: 'Method not allowed.' }, 405, { Allow: 'POST' });
  const session = await staffSession(request, deps);
  if (session instanceof Response) return session;
  const parsed = await readBoundedJson(request, 1024);
  if (!parsed || typeof parsed !== 'object') return deps.json({ error: 'Invalid request body.', code: 'INVALID_INPUT' }, 400);
  const body = parsed as Record<string, unknown>;
  const contentType = typeof body.contentType === 'string' ? body.contentType : '';
  const contentId = typeof body.contentId === 'string' ? body.contentId : '';
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!['post', 'story', 'short'].includes(contentType) || !UUID_RE.test(contentId)) {
    return deps.json({ error: 'Choose a post, story, or Short.', code: 'INVALID_INPUT' }, 422);
  }
  const result = await deps.callUserRpc('trust_shadowban_content', {
    p_content_type: contentType,
    p_content_id: contentId,
    p_reason: reason || 'shadowban',
  }, session.token);
  if (!result.ok) return deps.json({ error: 'The item could not be limited.', code: 'SHADOWBAN_FAILED' }, result.status >= 400 ? result.status : 502);
  const limited = result.data && typeof result.data === 'object' && (result.data as { ok?: unknown }).ok !== false;
  if (!limited) return deps.json({ error: 'The item could not be limited.', code: 'SHADOWBAN_FAILED' }, 404);
  if (deps.mirrorReach) await deps.mirrorReach(contentId, 0.1).catch(() => undefined);
  return deps.json(result.data ?? { ok: true });
}

export async function handleTrustUnfreeze(request: Request, deps: TrustStaffDeps): Promise<Response> {
  if (request.method !== 'POST') return deps.json({ error: 'Method not allowed.' }, 405, { Allow: 'POST' });
  const session = await staffSession(request, deps);
  if (session instanceof Response) return session;
  const parsed = await readBoundedJson(request, 1024);
  if (!parsed || typeof parsed !== 'object') return deps.json({ error: 'Invalid request body.', code: 'INVALID_INPUT' }, 400);
  const body = parsed as Record<string, unknown>;
  const topicId = typeof body.topicId === 'string' ? body.topicId : '';
  if (!UUID_RE.test(topicId)) {
    return deps.json({ error: 'Choose a topic.', code: 'INVALID_INPUT' }, 422);
  }
  const result = await deps.callUserRpc('trust_unfreeze_topic', { p_topic_id: topicId }, session.token);
  if (!result.ok) return deps.json({ error: 'The topic could not be reopened.', code: 'UNFREEZE_FAILED' }, result.status >= 400 ? result.status : 502);
  const cleared = result.data && typeof result.data === 'object' && (result.data as { ok?: unknown }).ok !== false;
  if (!cleared) return deps.json({ error: 'The topic could not be reopened.', code: 'UNFREEZE_FAILED' }, 404);
  return deps.json(result.data ?? { ok: true });
}
