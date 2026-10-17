/**
 * GET /api/org/page?id=<organization>&q=&category=&offset= — an organization's page on HIMMIH (owner,
 * 2026-10-10: "a organização deve ser clicável e abrir a página da organização onde mostra tudo";
 * "tudo pelo Workers"). Its profile, its facts, its categories, a page of its products and its open
 * jobs come in ONE database call (org_public_page, migration 20261010100000) made AS the viewer: the
 * browser reaches no table and no function for this page.
 *
 * Per request: a verified session, a valid id, bounded inputs, the per-user rate limit, then the one
 * call. The answer is per viewer (each product's `is_mine`, `viewer_is_member`), so it is never put in
 * a shared cache. A refusal the database authored (`not found`: unknown, suspended or closed) is a 404;
 * anything else — a 5xx, a timeout, a body that is not the page — is a 503, never an empty page that
 * would read as "this organization sells nothing".
 */
import { callUserRpc, type SupabaseRpcEnv } from './supabaseRpc';

export const ORG_PAGE_ROUTE = '/api/org/page';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATEGORY = /^[a-z_]{1,40}$/;
/** org_public_page reads the first 80 characters of the search; nothing longer is sent. */
const MAX_QUERY = 80;
/** The deepest page the database serves (it clamps there too). */
const MAX_OFFSET = 10_000;
/** Opening an organization and paging its products is a deliberate gesture: far above a human pace. */
const BURST_MAX = 60;
const HOURLY_MAX = 900;

export interface OrgPageDeps {
  getBearerToken: (request: Request) => string | null;
  getUserId: (token: string) => Promise<string | null>;
  allowRateLimit: (userId: string, kind: string, windowSeconds: number, max: number) => Promise<boolean>;
  json: (body: unknown, status?: number, headers?: Record<string, string>) => Response;
}

export interface OrgPageQuery {
  id: string;
  query: string | null;
  category: string | null;
  offset: number;
}

/** The page's inputs, or null when one of them is not acceptable (a 400). */
export function parseOrgPageQuery(url: URL): OrgPageQuery | null {
  const id = (url.searchParams.get('id') ?? '').trim();
  if (!UUID.test(id)) return null;
  // Control and format characters are not text anyone types into a search box.
  const typed = (url.searchParams.get('q') ?? '').replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
  const query = typed ? Array.from(typed).slice(0, MAX_QUERY).join('') : null;
  const category = (url.searchParams.get('category') ?? '').trim();
  if (category && !CATEGORY.test(category)) return null;
  const rawOffset = url.searchParams.get('offset');
  const offset = rawOffset === null || rawOffset === '' ? 0 : Number(rawOffset);
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_OFFSET) return null;
  return { id: id.toLowerCase(), query, category: category || null, offset };
}

/** True only for the page's own shape: an organization with an id and a name, and its four lists. */
export function isOrgPage(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const page = value as Record<string, unknown>;
  const org = page.organization;
  if (typeof org !== 'object' || org === null) return false;
  const { id, name } = org as Record<string, unknown>;
  return typeof id === 'string' && typeof name === 'string'
    && Array.isArray(page.products) && Array.isArray(page.jobs) && Array.isArray(page.categories)
    && typeof page.stats === 'object' && page.stats !== null;
}

export async function handleOrgPage(request: Request, url: URL, env: SupabaseRpcEnv, deps: OrgPageDeps): Promise<Response> {
  const token = deps.getBearerToken(request);
  const userId = token ? await deps.getUserId(token) : null;
  if (!token || !userId) return deps.json({ error: 'Invalid or expired session.' }, 401);

  const input = parseOrgPageQuery(url);
  if (!input) return deps.json({ error: 'Invalid request.' }, 400);

  if (!(await deps.allowRateLimit(userId, 'org-page-burst', 60, BURST_MAX))
      || !(await deps.allowRateLimit(userId, 'org-page', 3600, HOURLY_MAX))) {
    return deps.json({ error: 'Too many requests.' }, 429, { 'Retry-After': '60' });
  }

  const unavailable = () => deps.json({ error: 'This page is temporarily unavailable.' }, 503, { 'Retry-After': '10' });
  let result;
  try {
    result = await callUserRpc('org_public_page', {
      p_org_id: input.id, p_query: input.query, p_subcategory: input.category, p_offset: input.offset,
    }, token, env);
  } catch {
    return unavailable();
  }
  // `callUserRpc` resolves on a non-2xx: every refusal is read here, none falls through as a page.
  if (result.status === 404 || result.data?.code === 'P0002') return deps.json({ error: 'Not found.' }, 404);
  if (result.status === 401 || result.status === 403) return deps.json({ error: 'Invalid or expired session.' }, 401);
  if (!result.ok || !isOrgPage(result.data)) return unavailable();
  return deps.json(result.data, 200, { 'Cache-Control': 'private, max-age=30', Vary: 'Authorization' });
}
