import { readBoundedJson } from '../realtime/body';

export const LISTING_REPORT_ROUTE = '/api/trust/listing-report';

const TARGETS = new Set(['product', 'accommodation']);
const REASONS = new Set(['paid_not_received', 'suspicious']);

export interface ListingReportDeps {
  getBearerToken(request: Request): string | null;
  getUserId(token: string): Promise<string | null>;
  allowRateLimit(key: string, kind: string, windowSeconds: number, max: number): Promise<boolean>;
  callUserRpc(fn: string, args: Record<string, unknown>, token: string): Promise<{ ok: boolean; status: number; data: unknown }>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
}

export async function handleListingReport(request: Request, deps: ListingReportDeps): Promise<Response> {
  if (request.method !== 'POST') return deps.json({ error: 'Method not allowed.' }, 405, { Allow: 'POST' });
  const token = deps.getBearerToken(request);
  if (!token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  const userId = await deps.getUserId(token);
  if (!userId) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  if (!(await deps.allowRateLimit(userId, 'listing_report', 3600, 20))) {
    return deps.json({ error: 'Too many requests.', code: 'RATE_LIMITED' }, 429, { 'Retry-After': '3600' });
  }

  const parsed = await readBoundedJson(request, 1024);
  if (!parsed || typeof parsed !== 'object') {
    return deps.json({ error: 'Invalid request body.', code: 'INVALID_INPUT' }, 400);
  }
  const body = parsed as Record<string, unknown>;
  const targetType = typeof body.targetType === 'string' ? body.targetType : '';
  const targetId = typeof body.targetId === 'string' ? body.targetId : '';
  const reason = typeof body.reason === 'string' ? body.reason : '';
  if (!TARGETS.has(targetType) || !/^[0-9a-f-]{36}$/i.test(targetId) || !REASONS.has(reason)) {
    return deps.json({ error: 'Choose a listing and a reason.', code: 'REPORT_INVALID' }, 422);
  }

  const result = await deps.callUserRpc('trust_report_listing', {
    p_target_type: targetType,
    p_target_id: targetId,
    p_reason: reason,
  }, token);
  if (!result.ok) {
    return deps.json({ error: 'The report could not be sent.', code: 'REPORT_FAILED' }, result.status >= 400 ? result.status : 502);
  }
  return deps.json({ ok: true });
}
