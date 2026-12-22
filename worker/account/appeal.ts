import { readBoundedJson } from '../realtime/body';

export const ACCOUNT_APPEAL_ROUTE = '/api/account/appeal';

export interface AccountAppealDeps {
  getBearerToken(request: Request): string | null;
  getUserId(token: string): Promise<string | null>;
  allowRateLimit(key: string, kind: string, windowSeconds: number, max: number): Promise<boolean>;
  callUserRpc(fn: string, args: Record<string, unknown>, token: string): Promise<{ ok: boolean; status: number; data: unknown }>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
}

export async function handleAccountAppeal(request: Request, deps: AccountAppealDeps): Promise<Response> {
  if (request.method !== 'POST') return deps.json({ error: 'Method not allowed.' }, 405, { Allow: 'POST' });
  const token = deps.getBearerToken(request);
  if (!token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  const userId = await deps.getUserId(token);
  if (!userId) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  if (!(await deps.allowRateLimit(userId, 'account_appeal', 3600, 5))) {
    return deps.json({ error: 'Too many requests.', code: 'RATE_LIMITED' }, 429, { 'Retry-After': '3600' });
  }

  const parsed = await readBoundedJson(request, 2048);
  if (!parsed || typeof parsed !== 'object') {
    return deps.json({ error: 'Invalid request body.', code: 'INVALID_INPUT' }, 400);
  }
  const body = parsed as Record<string, unknown>;
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 8 || reason.length > 500) {
    return deps.json({ error: 'Write a short reason for the appeal.', code: 'APPEAL_REASON' }, 422);
  }

  const result = await deps.callUserRpc('trust_submit_appeal', { p_reason: reason }, token);
  if (!result.ok) {
    const hint = result.data && typeof result.data === 'object' ? (result.data as { hint?: string }).hint : undefined;
    if (hint === 'appeal_used' || result.status === 409) {
      return deps.json({ error: 'This account already used its appeal.', code: 'APPEAL_USED' }, 409);
    }
    return deps.json({ error: 'Appeal could not be sent.', code: 'APPEAL_FAILED' }, result.status >= 400 ? result.status : 502);
  }
  return deps.json({ ok: true, status: 'pending' });
}
