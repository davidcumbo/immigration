import { freshAccessToken } from './freshAccessToken';
import { AiLimitError, INSUFFICIENT_CREDITS_MESSAGE, parseLimitFromBody } from './aiClient';
import type { AiUsageStatus } from './aiUsageClient';
import { fetchWithin } from './timeoutSignal';

/**
 * Browser client for the AI immigration assessment (worker/ai/assessment.ts). The server owns
 * the prompt, the sources, the money and the validation; the page sends the destination, the
 * purpose and the member's notes, and shows what the database stored.
 */

export interface AssessmentSourceRef {
  id: string;
  country_code: string;
  topic: string;
  authority: string;
  title: string;
  source_url: string;
  language: string;
  verified: boolean;
}

export interface AssessmentPathwayRecord {
  id: string;
  rank: number;
  name: string;
  eligibility: 'likely' | 'possible' | 'unlikely' | 'unknown';
  summary: string;
  requirements: string[];
  steps: string[];
  risks: string[];
  estimated_cost: { amount_min: number; amount_max: number; currency: string; source_id: string } | null;
  estimated_timeline: { min_weeks: number; max_weeks: number; source_id: string } | null;
  source_ids: string[];
}

export interface AssessmentRecord {
  id: string;
  origin_country: string | null;
  destination_country: string;
  destination_code: string | null;
  purpose: string | null;
  summary: string;
  next_actions: Array<{ title: string; stage: string | null; priority: string; category: string }>;
  disclaimer: string;
  model_id: string;
  prompt_version: string;
  created_at: string;
  pathways: AssessmentPathwayRecord[];
  sources: AssessmentSourceRef[];
}

export class AssessmentQuotaError extends Error {
  constructor(message: string, readonly limit: number, readonly used: number) {
    super(message);
    this.name = 'AssessmentQuotaError';
  }
}

const UNAVAILABLE = 'A avaliação de imigração está temporariamente indisponível.';
const unavailable = () => new Error(UNAVAILABLE);
/** Reading the stored assessment never hangs the page. */
const READ_TIMEOUT_MS = 15_000;
/** A new one is a model's whole answer, written before anything comes back: only a dead connection lasts this long. */
const ASSESSMENT_TIMEOUT_MS = 90_000;

async function headers(userId: string | undefined, withJson: boolean): Promise<Record<string, string>> {
  const token = await freshAccessToken(userId);
  if (!token) throw new Error('Precisas de iniciar sessão.');
  return { Authorization: `Bearer ${token}`, ...(withJson ? { 'Content-Type': 'application/json' } : {}) };
}

export async function fetchLatestAssessment(userId?: string): Promise<AssessmentRecord | null> {
  const response = await fetchWithin('/api/ai/assessment', { headers: await headers(userId, false), cache: 'no-store' }, READ_TIMEOUT_MS, unavailable);
  if (response.status === 401) throw new Error('Sessão inválida ou expirada. Inicia sessão novamente.');
  const body = await response.json().catch(() => ({})) as { status?: string; assessment?: AssessmentRecord | null; error?: string };
  if (!response.ok || body.status !== 'ok') throw new Error(typeof body.error === 'string' && body.error ? body.error : UNAVAILABLE);
  return body.assessment ?? null;
}

export async function requestAssessment(
  input: { destination: string; origin?: string; purpose?: string; notes?: string; language: string },
  userId?: string,
): Promise<{ assessment: AssessmentRecord; missingInformation: string[]; usage: AiUsageStatus | null }> {
  const response = await fetchWithin('/api/ai/assessment', {
    method: 'POST',
    headers: await headers(userId, true),
    body: JSON.stringify(input),
  }, ASSESSMENT_TIMEOUT_MS, unavailable);
  const body = await response.json().catch(() => ({})) as Record<string, any>;
  if (response.status === 401) throw new Error('Sessão inválida ou expirada. Inicia sessão novamente.');
  if (response.status === 403 && body.code === 'quota') throw new AssessmentQuotaError(String(body.error ?? ''), Number(body.limit) || 0, Number(body.used) || 0);
  if (response.status === 429) {
    const limit = parseLimitFromBody(body);
    if (limit) throw new AiLimitError(body.error || INSUFFICIENT_CREDITS_MESSAGE, limit);
    throw new Error(typeof body.error === 'string' ? body.error : UNAVAILABLE);
  }
  if (!response.ok || body.status !== 'ok' || !body.assessment) throw new Error(typeof body.error === 'string' && body.error ? body.error : UNAVAILABLE);
  return {
    assessment: body.assessment as AssessmentRecord,
    missingInformation: Array.isArray(body.missing_information) ? body.missing_information.map(String) : [],
    usage: body.usage ?? null,
  };
}
