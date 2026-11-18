/**
 * The seller the owner types in Admin → Geral. One public read (anon RPC) and one admin write
 * (the caller's token; the database checks is_admin again). No service-role key.
 * Blank fields are stored as null and come back as empty strings.
 */

import { buildRpcRequest, callUserRpc, type RpcResult, type SupabaseRpcEnv } from './supabaseRpc';

export const LEGAL_SELLER_ROUTE = '/api/legal-seller';
export const LEGAL_SELLER_MAX_LENGTH = 200;

export interface LegalSellerDeps {
  getBearerToken: (request: Request) => string | null;
  getUserId: (token: string | null) => Promise<string | null>;
  readBoundedJson: (request: Request, maxBytes: number) => Promise<unknown>;
  allowRateLimit: (subject: string, bucket: string, windowSeconds: number, max: number) => Promise<boolean>;
  json: (data: unknown, status?: number, extra?: Record<string, string>) => Response;
}

export interface PublicSellerBody {
  companyName: string;
  registeredOffice: string;
  registrationNumber: string;
  governingLaw: string;
}

const EMPTY: PublicSellerBody = {
  companyName: '',
  registeredOffice: '',
  registrationNumber: '',
  governingLaw: '',
};

/** One admin field: plain text, no markup, at most 200 characters. Blank becomes null. */
export function cleanSellerField(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  if (text.length > LEGAL_SELLER_MAX_LENGTH) {
    throw new RangeError('seller_field_too_long');
  }
  return text;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function sellerFromRpc(data: unknown): PublicSellerBody {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object') return { ...EMPTY };
  const record = row as Record<string, unknown>;
  return {
    companyName: asText(record.company_name),
    registeredOffice: asText(record.registered_office),
    registrationNumber: asText(record.registration_number),
    governingLaw: asText(record.governing_law),
  };
}

async function readPublic(env: SupabaseRpcEnv): Promise<RpcResult> {
  const { url, init } = buildRpcRequest(
    env.SUPABASE_URL,
    'legal_seller_public',
    {},
    { Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`, apikey: env.SUPABASE_ANON_KEY },
    true,
  );
  const response = await fetch(url, init);
  const data: unknown = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, data };
}

function clientIp(request: Request): string {
  return request.headers.get('cf-connecting-ip') || 'anon';
}

export async function handleLegalSeller(
  request: Request,
  env: SupabaseRpcEnv,
  deps: LegalSellerDeps,
): Promise<Response> {
  if (request.method === 'GET') {
    const allowed = await deps.allowRateLimit(clientIp(request), 'legal-seller-read', 60, 120);
    if (!allowed) return deps.json({ error: 'Too many requests.' }, 429);
    const result = await readPublic(env);
    if (!result.ok) return deps.json({ error: 'Seller unavailable.' }, 503);
    return deps.json(sellerFromRpc(result.data), 200, { 'Cache-Control': 'public, max-age=60' });
  }

  if (request.method !== 'PUT') return deps.json({ error: 'Method not allowed.' }, 405);

  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!token || !userId) return deps.json({ error: 'Invalid or expired session.' }, 401);
  const allowed = await deps.allowRateLimit(userId, 'legal-seller-write', 60, 10);
  if (!allowed) return deps.json({ error: 'Too many requests.' }, 429);

  const admin = await callUserRpc('is_admin', {}, token, env).catch(() => null);
  if (!admin?.ok || admin.data !== true) return deps.json({ error: 'Forbidden.' }, 403);

  let body: unknown;
  try {
    body = await deps.readBoundedJson(request, 4096);
  } catch (error) {
    const tooLarge = error instanceof RangeError;
    return deps.json({ error: tooLarge ? 'Request body too large.' : 'Invalid request body.' }, tooLarge ? 413 : 400);
  }
  const record = body && typeof body === 'object' ? body as Record<string, unknown> : {};
  let fields: { company_name: string | null; registered_office: string | null; registration_number: string | null; governing_law: string | null };
  try {
    fields = {
      company_name: cleanSellerField(record.companyName),
      registered_office: cleanSellerField(record.registeredOffice),
      registration_number: cleanSellerField(record.registrationNumber),
      governing_law: cleanSellerField(record.governingLaw),
    };
  } catch {
    return deps.json({ error: 'Each field can hold 200 characters.' }, 400);
  }

  const saved = await callUserRpc('legal_seller_save', {
    p_company_name: fields.company_name,
    p_registered_office: fields.registered_office,
    p_registration_number: fields.registration_number,
    p_governing_law: fields.governing_law,
  }, token, env).catch(() => null);
  if (!saved?.ok) return deps.json({ error: 'Could not save.' }, saved?.status === 403 ? 403 : 503);
  return deps.json({
    companyName: fields.company_name ?? '',
    registeredOffice: fields.registered_office ?? '',
    registrationNumber: fields.registration_number ?? '',
    governingLaw: fields.governing_law ?? '',
  });
}
