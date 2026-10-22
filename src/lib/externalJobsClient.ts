import { freshAccessToken } from './freshAccessToken';

/**
 * Browser client for GET /api/jobs/external (worker/jobs/external.ts): jobs from the authorized
 * external boards, for a search HIMMIH Talent could not answer. The Worker reads the boards and
 * sanitizes what they send; this only carries the member's search words and shows the result.
 * No board is read from the browser, and nothing here touches the database.
 */

export interface ExternalJob {
  id: string;
  provider: string;
  provider_name: string;
  title: string;
  company: string | null;
  location: string | null;
  country_code: string | null;
  remote: boolean | null;
  salary: { min: number | null; max: number | null; currency: string | null } | null;
  published_at: string | null;
  url: string;
  attribution: string | null;
}

export interface ExternalJobsPayload {
  providers: string[];
  jobs: ExternalJob[];
  errors: Array<{ provider: string; reason: string }>;
  /** No board is configured: the search could not be made (not "none found"). */
  pending: boolean;
  message: string | null;
}

const UNAVAILABLE = 'A pesquisa em fontes externas está temporariamente indisponível.';

export async function fetchExternalJobs(
  params: { q?: string | null; country?: string | null; city?: string | null; remote?: boolean; limit?: number },
  userId?: string,
): Promise<ExternalJobsPayload> {
  const token = await freshAccessToken(userId);
  if (!token) throw new Error('Precisas de iniciar sessão.');
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q.slice(0, 80));
  if (params.country) search.set('country', params.country);
  if (params.city) search.set('city', params.city.slice(0, 80));
  if (typeof params.remote === 'boolean') search.set('remote', params.remote ? '1' : '0');
  if (params.limit) search.set('limit', String(params.limit));
  const response = await fetch(`/api/jobs/external?${search}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
  if (response.status === 401) throw new Error('Sessão inválida ou expirada. Inicia sessão novamente.');
  const body = await response.json().catch(() => ({})) as Partial<ExternalJobsPayload> & { status?: string; error?: string };
  if (!response.ok || body.status !== 'ok') throw new Error(typeof body.error === 'string' && body.error ? body.error : UNAVAILABLE);
  return {
    providers: Array.isArray(body.providers) ? body.providers : [],
    jobs: Array.isArray(body.jobs) ? body.jobs : [],
    errors: Array.isArray(body.errors) ? body.errors : [],
    pending: body.pending === true,
    message: typeof body.message === 'string' ? body.message : null,
  };
}
