/**
 * HIMMIH Ads API — served by the existing `immigration` Worker on ads.immitrip.com.
 *
 *   ads.immitrip.com/api/ads/*   Ads Manager backend (cookie session, CSRF-protected)
 *   immitrip.com/api/ads/sso/start   the one Ads route on the social host (bearer token)
 *
 * The Worker is a thin, strict gateway. Every business rule — membership, roles, money,
 * moderation — lives in the SECURITY DEFINER RPCs (supabase/migrations/20260924*_himmih_ads_*),
 * which the Worker calls WITH THE USER'S OWN ADS ACCESS TOKEN so Postgres enforces them
 * exactly as it would for a direct call. What the Worker adds is what a database cannot do:
 * host isolation, the session cookie, CSRF, rate limits per category, byte-level upload
 * validation, the card-payment hand-off (worker/billing/payments/ads.ts), the bank-transfer evidence
 * (worker/transferEvidence.ts, shared with immitrip.com and HIMMIH Business), and controlled error messages.
 *
 * CORS: none. No Access-Control-* header is ever emitted, so no other origin — including the
 * social host — can read an Ads response. The Ads frontend calls these routes same-origin.
 */
import { adsCallbackUrl, expectedAdsOrigin, isSocialOrigin, surfaceForUrl } from "./hosts";
import {
  ADS_SESSION_COOKIE,
  ADS_SESSION_MAX_AGE_SECONDS,
  HANDOFF_CODE_RE,
  PKCE_CHALLENGE_RE,
  PKCE_VERIFIER_RE,
  type AdsSession,
  clearSessionCookie,
  csrfTokenFor,
  csrfTokenValid,
  newSession,
  openSession,
  pkceChallenge,
  randomToken,
  readCookie,
  sealSession,
  sessionCookie,
  sha256Hex,
} from "./session";
import {
  AD_IMAGE_MAX_BYTES, AD_VIDEO_MAX_BYTES, AD_VIDEO_MAX_SECONDS, AdImageError, AdVideoError,
  checkAdVideoShape, inspectAdImage, isMp4Container, stripMp4Metadata,
} from "./media";
import { IMAGE_PROFILES, judgeImage, measureImage, normalizeImage, type ImagesBinding } from "../imageProfile";
import { checkDeliveryProfile, probeMp4 } from "../shorts";
import type { PaymentErrorBody, PaymentErrorCode } from "../../src/lib/paymentContract";
import { adsBillingMethods, confirmAdsCheckout, startAdsCardDeposit } from "../billing/payments/ads";
import type { CheckoutPrincipal } from "../billing/payments/checkout";
import type { PaymentsDeps, PaymentsEnv } from "../billing/payments/env";
import type { Env } from "../index";
import { mintSeparateSession, refreshTokens, revokeSession } from "../sso/core";
import {
  TRANSFER_EVIDENCE_BODY_MAX_BYTES, TRANSFER_EVIDENCE_PURPOSES, deleteTransferEvidencePhoto, edgeCountry, recordTransferEvidence,
  streamTransferEvidencePhoto, type EvidenceOutcome,
} from "../transferEvidence";

export interface AdsEnv extends PaymentsEnv {
  SIGNING_SECRET: string;
  MEDIA: R2Bucket;
  /** Cloudflare Images: re-encodes an out-of-profile creative image (worker/imageProfile.ts). */
  IMAGES?: ImagesBinding;
}

/** Existing, reviewed helpers from worker/index.ts, injected so nothing is re-implemented. */
export interface AdsDeps {
  securityHeaders: Record<string, string>;
  getUserId(token: string | null): Promise<string | null>;
  getBearerToken(request: Request): string | null;
  allowRateLimit(key: string, kind: string, windowSeconds: number, max: number, cost?: number): Promise<boolean>;
  readBoundedJson<T>(request: Request, maxBytes: number): Promise<T>;
  readBoundedBody(request: Request, maxBytes: number): Promise<Uint8Array>;
  /** The card-payment seam: the Ads routes have no `json`, `waitUntil`, clock or fresh user lookup of their own. */
  payments: PaymentsDeps;
}

const RPC_TIMEOUT_MS = 10_000;
const MAX_RPC_BODY_BYTES = 32 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RateClass = "read" | "write" | "save" | "account" | "invite" | "submit" | "admin" | "admin_money";

/** [max, windowSeconds] per user per class. Separate budgets, never one global limiter. */
export const ADS_RATE_LIMITS: Record<RateClass | "sso_start" | "sso_exchange_ip" | "upload" | "upload_bytes" | "deposit" | "confirm" | "evidence", readonly [number, number]> = {
  read: [300, 60],
  write: [60, 60],
  save: [120, 60],
  account: [5, 3600],
  invite: [20, 3600],
  submit: [30, 3600],
  admin: [300, 60],
  admin_money: [30, 3600],
  sso_start: [20, 600],
  sso_exchange_ip: [30, 600],
  upload: [60, 3600],
  upload_bytes: [200 * 1024 * 1024, 86400],
  deposit: [10, 3600],
  confirm: [30, 600],
  // Bank-transfer evidence (worker/transferEvidence.ts): the location and selfie before a transfer request.
  evidence: [30, 3600],
};

/**
 * The complete list of database functions reachable through the gateway. Anything else —
 * including every internal ledger function and every service-role function — is a 404.
 */
export const ADS_RPC_ALLOWLIST: Record<string, RateClass> = {
  ads_bootstrap: "read",
  // The first-visit guide (migration 20261107190000): the member's own progress, ads_* chapters only.
  ads_guide_get: "read",
  ads_guide_set: "write",
  ads_account_summary: "read",
  ads_account_timeseries: "read",
  ads_list_campaigns: "read",
  ads_get_campaign: "read",
  ads_list_creatives: "read",
  ads_list_members: "read",
  ads_billing_overview: "read",
  ads_list_audit: "read",
  ads_campaign_report: "read",
  ads_list_ad_sets: "read",
  ads_list_ads: "read",
  ads_report: "read",
  ads_create_account: "account",
  ads_update_account: "write",
  ads_invite_member: "invite",
  ads_respond_invitation: "write",
  ads_revoke_invitation: "write",
  ads_set_member_role: "write",
  ads_leave_account: "write",
  ads_request_verification: "write",
  ads_save_creative: "save",
  ads_save_campaign: "save",
  ads_submit_campaign: "submit",
  ads_withdraw_campaign: "write",
  ads_set_campaign_paused: "write",
  ads_end_campaign: "write",
  ads_change_campaign_budget: "write",
  ads_admin_queue: "admin",
  ads_admin_settings: "admin",
  ads_admin_search_accounts: "admin",
  ads_admin_review_campaign: "admin",
  ads_admin_review_verification: "admin",
  ads_admin_set_account_level: "admin",
  ads_admin_set_tier: "admin",
  ads_admin_update_setting: "admin",
  ads_admin_block_domain: "admin",
  ads_admin_resolve_case: "admin",
  ads_admin_resolve_report: "admin",
  ads_admin_money: "admin_money",
  // Bank-transfer deposits: the member asks and cancels, staff confirm what actually arrived.
  ads_request_manual_deposit: "submit",
  ads_cancel_manual_deposit: "write",
  ads_list_manual_deposits: "read",
  ads_admin_list_manual_deposits: "admin",
  ads_admin_confirm_manual_deposit: "admin_money",
  ads_admin_reject_manual_deposit: "admin_money",
  // The evidence of the HA- references the transfer queue shows (the database answers Ads staff only, and records it).
  ads_admin_transfer_evidence: "admin",
  // "Promote with HIMMIH Ads" from a Talent job (database checks account, organization and job).
  ads_talent_job_reference: "read",
  ads_post_promote_reference: "read",
  ads_mark_campaign_promote_post: "write",
  ads_list_leads: "read",
  // The account's look (dark, light, pink or mono), read and saved by the member for their own account only
  // (20261107140000_looks_business_ads.sql): Ads Manager always follows it.
  ads_account_preferences: "read",
  ads_set_account_theme: "write",
  // Settings › Acessibilidade on the account (20261107200000): the caller's own row only.
  ads_set_account_accessibility: "write",
};

/**
 * Service-role functions the Ads Worker may call — and nothing else with that key.
 *
 * The last three are called from the social surface (worker/index.ts) for the signed-in reader,
 * with the user id taken from the verified token: delivery events, ad reports and the staff
 * preview. Each takes `p_user_id` precisely so that no browser can name someone else.
 */
const ADS_SERVICE_RPCS = new Set([
  "ads_sso_redeem",
  "ads_register_media_asset",
  "ads_register_video_asset",
  "ads_ingest_events_v2",
  "ads_report_unit",
  "ads_inventory_preview",
  "ads_record_site_conversion",
]);

class AdsHttpError extends Error {
  constructor(readonly status: number, message: string, readonly clearCookie = false) {
    super(message);
  }
}

function logEvent(msg: string, fields: Record<string, unknown> = {}): void {
  // Structured, payload-free: ids and outcomes only, never tokens, emails or request bodies.
  console.log(JSON.stringify({ msg, ...fields }));
}

function jsonResponse(deps: AdsDeps, data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...deps.securityHeaders, ...extra },
  });
}

async function userRpc(env: AdsEnv, token: string, fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: any }> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, apikey: env.SUPABASE_ANON_KEY },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });
  const data = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, data };
}

export async function adsServiceRpc(env: AdsEnv, fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: any }> {
  if (!ADS_SERVICE_RPCS.has(fn)) throw new Error(`ads service rpc not allowed: ${fn}`);
  if (!env.SUPABASE_SERVICE_ROLE_KEY) throw new AdsHttpError(503, "HIMMIH Ads is not configured yet.");
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });
  const data: any = await response.json().catch(() => null);
  if (!response.ok) logEvent("ads_service_rpc_failed", { fn, status: response.status, code: data?.code });
  return { ok: response.ok, status: response.status, data };
}

/**
 * Maps a PostgREST error to a controlled response. Only messages the Ads migrations authored
 * (prefixed "ads: ") are shown to the user; anything else — constraint names, SQL, stack-ish
 * detail — becomes a generic message and is logged server-side by code only.
 */
export function mapRpcError(status: number, data: any): { status: number; error: string } {
  const code: string = typeof data?.code === "string" ? data.code : "";
  const message: string = typeof data?.message === "string" ? data.message : "";
  const own = message.startsWith("ads: ") ? message.slice(5).slice(0, 300) : null;
  const byCode: Record<string, number> = {
    "42501": 403, P0002: 404, "22023": 400, "22001": 400, "23514": 400, "22P02": 400, "40001": 409, "54000": 429,
    PGRST202: 404,
  };
  if (own) return { status: byCode[code] ?? 400, error: own.charAt(0).toUpperCase() + own.slice(1) };
  if (status === 401 || code === "PGRST301") return { status: 401, error: "Your session has expired. Sign in again." };
  if (code === "PGRST202") return { status: 404, error: "Not found." };
  if (code === "42501") return { status: 403, error: "You do not have access to this." };
  if (code === "23505") return { status: 409, error: "This was already done." };
  if (["22001", "22023", "23514", "22P02", "23502"].includes(code)) return { status: 400, error: "Some of the information is not valid." };
  return { status: status >= 500 || !status ? 502 : 400, error: "The request could not be completed. Try again." };
}

// ── Session ──────────────────────────────────────────────────────────────────────────────

interface ResolvedSession {
  session: AdsSession;
  /** Set when the access token was refreshed and the cookie must be rewritten. */
  setCookie?: string;
}

export async function resolveAdsSession(request: Request, env: AdsEnv, deps: AdsDeps): Promise<ResolvedSession | null> {
  const raw = readCookie(request.headers.get("Cookie"), ADS_SESSION_COOKIE);
  const session = await openSession(raw, env.SIGNING_SECRET);
  if (!session) return null;
  const now = Math.floor(Date.now() / 1000);
  let setCookie: string | undefined;
  if (session.exp - 60 <= now) {
    const refreshed = await refreshTokens(env, session.rt);
    if (!refreshed) return null;
    session.at = refreshed.at;
    session.rt = refreshed.rt;
    session.exp = refreshed.exp;
    setCookie = sessionCookie(await sealSession(session, env.SIGNING_SECRET), session.abs - now);
  }
  // Same revocation/ban check every authenticated route uses (cached briefly per token).
  const uid = await deps.getUserId(session.at);
  if (!uid || uid !== session.uid) return null;
  return { session, setCookie };
}

function requireSameOriginWrite(request: Request, url: URL): void {
  const origin = request.headers.get("Origin");
  if (origin !== expectedAdsOrigin(url)) throw new AdsHttpError(403, "Request origin not allowed.");
  const site = request.headers.get("Sec-Fetch-Site");
  if (site && site !== "same-origin") throw new AdsHttpError(403, "Request origin not allowed.");
}

function requireJson(request: Request): void {
  const type = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") throw new AdsHttpError(415, "Expected JSON.");
}

async function requireSessionWrite(request: Request, url: URL, env: AdsEnv, deps: AdsDeps): Promise<ResolvedSession> {
  requireSameOriginWrite(request, url);
  const resolved = await resolveAdsSession(request, env, deps);
  if (!resolved) throw new AdsHttpError(401, "Your session has expired. Sign in again.", true);
  if (!(await csrfTokenValid(resolved.session, request.headers.get("X-CSRF-Token"), env.SIGNING_SECRET))) {
    throw new AdsHttpError(403, "Security check failed. Reload the page and try again.");
  }
  return resolved;
}

async function rateLimit(deps: AdsDeps, userKey: string, cls: keyof typeof ADS_RATE_LIMITS, cost = 1): Promise<void> {
  const [max, windowSeconds] = ADS_RATE_LIMITS[cls];
  if (!(await deps.allowRateLimit(userKey, `ads-${cls}`, windowSeconds, max, cost))) {
    throw new AdsHttpError(429, "Too many requests. Please wait a moment and try again.");
  }
}

// ── SSO handoff ──────────────────────────────────────────────────────────────────────────

/** immitrip.com: the signed-in HIMMIH tab asks for a one-time handoff code. */
async function handleSsoStart(request: Request, url: URL, env: AdsEnv, deps: AdsDeps): Promise<Response> {
  if (!isSocialOrigin(request.headers.get("Origin"), url)) throw new AdsHttpError(403, "Request origin not allowed.");
  requireJson(request);
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId || !token) throw new AdsHttpError(401, "Sign in to HIMMIH first.");
  await rateLimit(deps, userId, "sso_start");

  let body: { challenge?: unknown };
  try {
    body = await deps.readBoundedJson(request, 1024);
  } catch {
    throw new AdsHttpError(400, "Invalid request.");
  }
  if (typeof body?.challenge !== "string" || !PKCE_CHALLENGE_RE.test(body.challenge)) {
    throw new AdsHttpError(400, "Invalid request.");
  }
  const code = randomToken(32);
  const result = await userRpc(env, token, "ads_sso_issue", { p_code_hash: await sha256Hex(code), p_challenge: body.challenge });
  if (!result.ok) {
    const mapped = mapRpcError(result.status, result.data);
    throw new AdsHttpError(mapped.status, mapped.error);
  }
  logEvent("ads_sso_issued", { user: userId });
  // The destination is a constant; only the code travels, and in the URL FRAGMENT, which is
  // never sent to any server or leaked through Referer.
  return jsonResponse(deps, { callback_url: adsCallbackUrl(url), code, expires_in: 60 });
}

/** ads.immitrip.com: the Ads tab redeems the code with its PKCE verifier. */
async function handleSsoExchange(request: Request, url: URL, env: AdsEnv, deps: AdsDeps): Promise<Response> {
  requireSameOriginWrite(request, url);
  requireJson(request);
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  await rateLimit(deps, `ip:${ip}`, "sso_exchange_ip");
  if (!env.SUPABASE_SERVICE_ROLE_KEY) throw new AdsHttpError(503, "HIMMIH Ads is not configured yet.");

  let body: { code?: unknown; verifier?: unknown };
  try {
    body = await deps.readBoundedJson(request, 1024);
  } catch {
    throw new AdsHttpError(400, "Invalid request.");
  }
  if (typeof body?.code !== "string" || !HANDOFF_CODE_RE.test(body.code)
      || typeof body?.verifier !== "string" || !PKCE_VERIFIER_RE.test(body.verifier)) {
    throw new AdsHttpError(400, "Invalid request.");
  }

  const expired = new AdsHttpError(400, "This sign-in link has expired. Start again from HIMMIH.");
  const redeemed = await adsServiceRpc(env, "ads_sso_redeem", {
    p_code_hash: await sha256Hex(body.code),
    p_verifier_challenge: await pkceChallenge(body.verifier),
  });
  const userId: string | undefined = redeemed.data?.user_id;
  const email: string | undefined = redeemed.data?.email;
  if (!redeemed.ok || !userId || !email) {
    logEvent("ads_sso_exchange_refused");
    throw expired;
  }

  // Mint a SEPARATE Supabase session for Ads: a one-time admin link token, verified at once.
  const minted = await mintSeparateSession(env, userId, email, (stage, status) => logEvent("ads_sso_mint_failed", { stage, status }));
  if (!minted) throw expired;
  const session = newSession(userId, minted.at, minted.rt, minted.exp);
  logEvent("ads_sso_exchanged", { user: userId });
  return jsonResponse(deps, { ok: true }, 200, {
    "Set-Cookie": sessionCookie(await sealSession(session, env.SIGNING_SECRET), ADS_SESSION_MAX_AGE_SECONDS),
  });
}

async function handleSessionRead(request: Request, env: AdsEnv, deps: AdsDeps): Promise<Response> {
  const resolved = await resolveAdsSession(request, env, deps);
  if (!resolved) {
    const hadCookie = readCookie(request.headers.get("Cookie"), ADS_SESSION_COOKIE) !== null;
    return jsonResponse(deps, { authenticated: false }, 200, hadCookie ? { "Set-Cookie": clearSessionCookie() } : {});
  }
  return jsonResponse(
    deps,
    { authenticated: true, user_id: resolved.session.uid, csrf_token: await csrfTokenFor(resolved.session, env.SIGNING_SECRET) },
    200,
    resolved.setCookie ? { "Set-Cookie": resolved.setCookie } : {},
  );
}

async function handleLogout(request: Request, url: URL, env: AdsEnv, deps: AdsDeps): Promise<Response> {
  requireSameOriginWrite(request, url);
  const resolved = await resolveAdsSession(request, env, deps);
  if (resolved) {
    if (!(await csrfTokenValid(resolved.session, request.headers.get("X-CSRF-Token"), env.SIGNING_SECRET))) {
      throw new AdsHttpError(403, "Security check failed. Reload the page and try again.");
    }
    // Revokes only the Ads session (scope=local); the HIMMIH session is untouched.
    await revokeSession(env, resolved.session.at);
  }
  return jsonResponse(deps, { ok: true }, 200, { "Set-Cookie": clearSessionCookie() });
}

// ── RPC gateway ──────────────────────────────────────────────────────────────────────────

async function handleRpc(name: string, request: Request, url: URL, env: AdsEnv, deps: AdsDeps): Promise<Response> {
  const cls = Object.prototype.hasOwnProperty.call(ADS_RPC_ALLOWLIST, name) ? ADS_RPC_ALLOWLIST[name] : undefined;
  if (!cls) throw new AdsHttpError(404, "Not found.");
  requireJson(request);
  const { session, setCookie } = await requireSessionWrite(request, url, env, deps);
  await rateLimit(deps, session.uid, cls);

  let args: unknown;
  try {
    args = await deps.readBoundedJson(request, MAX_RPC_BODY_BYTES);
  } catch (error) {
    throw new AdsHttpError(error instanceof RangeError ? 413 : 400, error instanceof RangeError ? "Request too large." : "Invalid request.");
  }
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new AdsHttpError(400, "Invalid request.");
  for (const key of Object.keys(args)) {
    if (!/^p_[a-z_]{1,40}$/.test(key)) throw new AdsHttpError(400, "Invalid request.");
  }

  const result = await userRpc(env, session.at, name, args as Record<string, unknown>);
  const extra: Record<string, string> = setCookie ? { "Set-Cookie": setCookie } : {};
  if (!result.ok) {
    const mapped = mapRpcError(result.status, result.data);
    if (mapped.status >= 500) logEvent("ads_rpc_failed", { fn: name, status: result.status, code: result.data?.code });
    return jsonResponse(deps, { error: mapped.error }, mapped.status, extra);
  }
  return jsonResponse(deps, { data: result.data }, 200, extra);
}

// ── Bank-transfer evidence (worker/transferEvidence.ts) ─────────────────────────────────

function evidenceResponse(deps: AdsDeps, outcome: EvidenceOutcome, setCookie?: string): Response {
  return jsonResponse(deps, outcome.body, outcome.status, setCookie ? { "Set-Cookie": setCookie } : {});
}

/** POST /api/ads/transfer-evidence (multipart): the advertiser's location and selfie, just before an HA- request. */
async function handleEvidenceRecord(request: Request, url: URL, env: AdsEnv, deps: AdsDeps): Promise<Response> {
  const { session, setCookie } = await requireSessionWrite(request, url, env, deps);
  await rateLimit(deps, session.uid, "evidence");
  let form: FormData;
  try {
    const body = await deps.readBoundedBody(request, TRANSFER_EVIDENCE_BODY_MAX_BYTES);
    form = await new Response(body, { headers: { "Content-Type": request.headers.get("Content-Type") || "" } }).formData();
  } catch (error) {
    throw new AdsHttpError(error instanceof RangeError ? 413 : 400, error instanceof RangeError ? "Request too large." : "Invalid request.");
  }
  const outcome = await recordTransferEvidence({
    env, userId: session.uid, form, allowed: TRANSFER_EVIDENCE_PURPOSES.ads,
    networkCountry: edgeCountry(request), userAgent: request.headers.get("User-Agent"),
  });
  return evidenceResponse(deps, outcome, setCookie);
}

/** GET /api/ads/transfer-evidence/photo?id=… — one selfie, for Ads staff (the database decides and records it). */
async function handleEvidencePhoto(request: Request, url: URL, env: AdsEnv, deps: AdsDeps): Promise<Response> {
  const site = request.headers.get("Sec-Fetch-Site");
  if (site && site !== "same-origin") throw new AdsHttpError(403, "Request origin not allowed.");
  const resolved = await resolveAdsSession(request, env, deps);
  if (!resolved) throw new AdsHttpError(401, "Your session has expired. Sign in again.", true);
  await rateLimit(deps, resolved.session.uid, "admin");
  const result = await streamTransferEvidencePhoto(env, (fn, args) => userRpc(env, resolved.session.at, fn, args), url.searchParams.get("id") || "", deps.securityHeaders);
  if (!(result instanceof Response)) return evidenceResponse(deps, result, resolved.setCookie);
  if (resolved.setCookie) result.headers.set("Set-Cookie", resolved.setCookie);
  return result;
}

/** POST /api/ads/transfer-evidence/photo/delete { id } — Ads staff delete a selfie. */
async function handleEvidenceDelete(request: Request, url: URL, env: AdsEnv, deps: AdsDeps): Promise<Response> {
  requireJson(request);
  const { session, setCookie } = await requireSessionWrite(request, url, env, deps);
  await rateLimit(deps, session.uid, "admin");
  let body: { id?: unknown };
  try {
    body = await deps.readBoundedJson<{ id?: unknown }>(request, 1024);
  } catch (error) {
    throw new AdsHttpError(error instanceof RangeError ? 413 : 400, error instanceof RangeError ? "Request too large." : "Invalid request.");
  }
  return evidenceResponse(deps, await deleteTransferEvidencePhoto(env, (fn, args) => userRpc(env, session.at, fn, args), body?.id), setCookie);
}

// ── Creative image upload ────────────────────────────────────────────────────────────────

async function handleCreativeUpload(request: Request, url: URL, env: AdsEnv, deps: AdsDeps): Promise<Response> {
  const { session } = await requireSessionWrite(request, url, env, deps);
  await rateLimit(deps, session.uid, "upload");
  const limit = AD_IMAGE_MAX_BYTES + 64 * 1024;
  let form: FormData;
  try {
    const body = await deps.readBoundedBody(request, limit);
    form = await new Response(body, { headers: { "Content-Type": request.headers.get("Content-Type") || "" } }).formData();
  } catch (error) {
    throw new AdsHttpError(error instanceof RangeError ? 413 : 400, error instanceof RangeError ? "Images must be 5 MB or smaller." : "Invalid upload.");
  }
  const accountId = String(form.get("account_id") || "");
  const file = form.get("file");
  if (!UUID_RE.test(accountId) || !(file instanceof File)) throw new AdsHttpError(400, "Invalid upload.");
  const original = new Uint8Array(await file.arrayBuffer());

  // The platform's image profile first (worker/imageProfile.ts — AGENTS.md "Media Uploads"): an
  // image inside it is kept as sent; one too large in pixels or bytes, or a HEIC, is re-encoded
  // HERE through the IMAGES binding — the Manager compresses before it uploads, but a modified
  // client proves nothing — and what cannot be re-encoded is refused, never kept oversized.
  const verdict = judgeImage(measureImage(original), original.byteLength, IMAGE_PROFILES.standard);
  if (verdict.action === "reject") {
    throw new AdsHttpError(415, verdict.reason === "image_dimensions" ? "The image is too large in pixels." : "The image could not be read.");
  }
  let profiled = original;
  if (verdict.action === "normalize") {
    const normalized = await normalizeImage(env.IMAGES, original, IMAGE_PROFILES.standard);
    if (!normalized) throw new AdsHttpError(415, "The image could not be prepared. Upload a smaller JPEG, PNG or WebP image.");
    profiled = normalized;
  }

  // Then the ads rules on exactly what will be stored: a static JPEG/PNG/WebP, at least 200 px a
  // side, 9:16 to 1.91:1, with EXIF/XMP/comments (camera, location) taken out (worker/ads/media.ts).
  let image;
  try {
    image = inspectAdImage(profiled);
  } catch (error) {
    throw new AdsHttpError(415, error instanceof AdImageError ? error.message : "The image could not be read.");
  }
  await rateLimit(deps, session.uid, "upload_bytes", image.bytes.length);

  const key = `ads/${accountId.toLowerCase()}/${crypto.randomUUID()}.${image.extension}`;
  await env.MEDIA.put(key, image.bytes, { httpMetadata: { contentType: image.type } });
  const registered = await adsServiceRpc(env, "ads_register_media_asset", {
    p_account_id: accountId,
    p_user_id: session.uid,
    p_media_key: key,
    p_media_type: image.type,
    p_width: image.width,
    p_height: image.height,
    p_byte_size: image.bytes.length,
    p_sha256: await sha256Hex(image.bytes),
  });
  if (!registered.ok || !registered.data?.id) {
    // Not a member (or not allowed to manage creatives): the stored object is removed again.
    await env.MEDIA.delete(key).catch(() => undefined);
    const mapped = mapRpcError(registered.status, registered.data);
    throw new AdsHttpError(mapped.status, mapped.error);
  }
  return jsonResponse(deps, { data: { id: registered.data.id, media_key: key, width: image.width, height: image.height } });
}

// ── Creative video upload ────────────────────────────────────────────────────────────────

/**
 * An advertiser's video. A thumbnail (poster image asset) is REQUIRED — uploaded first through
 * the image route and named here by `poster_asset_id`. No video is registered without one.
 *
 * The bytes are stored only once they pass, in this order: an MP4 container by its own signature;
 * the uploader's metadata taken out (location, device); the platform's delivery profile, read
 * from the stored object by `probeMp4` and judged by `checkDeliveryProfile` exactly as for Shorts
 * and stories (H.264/AAC, non-fragmented, fast-start, ≤720p, ≤30 fps, ≤3.5 Mbps); and the ads
 * rules (≤ AD_VIDEO_MAX_SECONDS, 9:16 to 16:9). Anything that fails is deleted before a row can
 * point at it. The Manager compresses to that profile and always captures a thumbnail before it
 * uploads (`prepareVideoForDelivery` + `capturePosterFrame`); this route is the control.
 *
 * The body is the MP4 itself (the account and the thumbnail are in the query), not a form: a form
 * would hold the video in memory three or four times over while it was parsed and copied, and a
 * 30 MB clip times four is most of the 128 MB a Worker has. Read once, cleaned in place, stored.
 */
async function handleCreativeVideoUpload(request: Request, url: URL, env: AdsEnv, deps: AdsDeps): Promise<Response> {
  const { session } = await requireSessionWrite(request, url, env, deps);
  await rateLimit(deps, session.uid, "upload");
  const accountId = url.searchParams.get("account_id") || "";
  const posterId = url.searchParams.get("poster_asset_id") || "";
  // Thumbnail is mandatory: refuse before reading the body when the poster id is missing/invalid.
  if (!UUID_RE.test(accountId)) throw new AdsHttpError(400, "Invalid upload.");
  if (!UUID_RE.test(posterId)) throw new AdsHttpError(400, "A thumbnail is required for every video ad.");
  let bytes: Uint8Array;
  try {
    bytes = await deps.readBoundedBody(request, AD_VIDEO_MAX_BYTES);
  } catch (error) {
    throw new AdsHttpError(error instanceof RangeError ? 413 : 400, error instanceof RangeError ? "Videos must be 30 MB or smaller." : "Invalid upload.");
  }
  if (!isMp4Container(bytes)) throw new AdsHttpError(415, "Use an MP4 video.");
  await rateLimit(deps, session.uid, "upload_bytes", bytes.byteLength);

  stripMp4Metadata(bytes);
  const key = `ads/${accountId.toLowerCase()}/${crypto.randomUUID()}.mp4`;
  await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: "video/mp4" } });
  const refuse = async (message: string): Promise<never> => {
    await env.MEDIA.delete(key).catch(() => undefined);
    throw new AdsHttpError(415, message);
  };

  // Same security path as Shorts/stories: probe the stored bytes, then checkDeliveryProfile.
  const probed = await probeMp4(env as unknown as Env, key, bytes.byteLength, AD_VIDEO_MAX_SECONDS);
  if (!probed.ok || !probed.media.hasVideo) return refuse("The video could not be read. Upload an MP4 (H.264) video.");
  if (checkDeliveryProfile(probed.media, bytes.byteLength)) {
    return refuse("This video is not prepared for delivery (H.264/AAC, up to 720p and 30 fps). Choose it again in the Manager so it is prepared before upload.");
  }
  try {
    checkAdVideoShape(probed.media.width, probed.media.height, probed.media.durationSeconds);
  } catch (error) {
    return refuse(error instanceof AdVideoError ? error.message : "The video could not be read.");
  }

  const durationMs = Math.round(probed.media.durationSeconds * 1000);
  // ads_register_video_asset also refuses when poster_asset_id is not an image on this account.
  const registered = await adsServiceRpc(env, "ads_register_video_asset", {
    p_account_id: accountId,
    p_user_id: session.uid,
    p_media_key: key,
    p_width: probed.media.width,
    p_height: probed.media.height,
    p_byte_size: bytes.byteLength,
    p_sha256: await sha256Hex(bytes),
    p_duration_ms: durationMs,
    p_poster_asset_id: posterId,
  });
  if (!registered.ok || !registered.data?.id) {
    await env.MEDIA.delete(key).catch(() => undefined);
    const mapped = mapRpcError(registered.status, registered.data);
    throw new AdsHttpError(mapped.status, mapped.error);
  }
  return jsonResponse(deps, {
    data: {
      id: registered.data.id,
      media_key: key,
      width: probed.media.width,
      height: probed.media.height,
      duration_ms: durationMs,
      poster_asset_id: posterId,
    },
  });
}

// ── Card deposits (HandyPay) ─────────────────────────────────────────────────────────────
// The sessions, the amounts and every rule live in the database and in worker/billing/payments; this
// file only authenticates the advertiser, spends the Ads rate budgets and turns the outcome into a response.

/** Per client address, beside the per-advertiser `deposit` budget: a card checkout costs a provider call. */
const DEPOSIT_IP_LIMIT: readonly [number, number] = [20, 3600];
const PAYMENT_BODY_MAX_BYTES = 1024;

/** The Ads sentences for a refusal of the payments module. Every one is in the translated catalogue. */
function paymentFailureMessage(code: PaymentErrorCode, status: number, providerFallback: string): string {
  switch (code) {
    case "unauthorized":
      return "Your session has expired. Sign in again.";
    case "invalid_request":
    case "too_large":
      return "Invalid request.";
    case "forbidden":
      return "You do not have access to this.";
    case "not_found":
    case "no_card_subscription":
      return "Not found.";
    case "card_unavailable":
      return status === 503 ? "Card payments are not configured yet." : "Card payment is not available for this account.";
    case "already_subscribed":
    case "checkout_in_progress":
      return "This was already done.";
    case "rate_limited":
      return "Too many requests. Please wait a moment and try again.";
    case "provider_unavailable":
      return providerFallback;
  }
}

function paymentFailure(
  deps: AdsDeps,
  failure: { readonly code: PaymentErrorCode; readonly status: number; readonly retryAfter?: number },
  providerFallback: string,
  extra: Record<string, string>,
): Response {
  const body: PaymentErrorBody = {
    error: paymentFailureMessage(failure.code, failure.status, providerFallback),
    code: failure.code,
    ...(failure.retryAfter === undefined ? {} : { retry_after: failure.retryAfter }),
  };
  const headers = failure.retryAfter === undefined ? extra : { ...extra, "Retry-After": String(failure.retryAfter) };
  return jsonResponse(deps, body, failure.status, headers);
}

/** The advertiser the payments module acts for: the id the session was opened for and the token they hold. */
function paymentPrincipal(session: AdsSession): CheckoutPrincipal {
  return { userId: session.uid, accessToken: session.at };
}

/** A money route re-checks the account with the identity provider; the cached lookup of a read is not enough to spend on. */
async function requireFreshSession(deps: AdsDeps, session: AdsSession): Promise<void> {
  if ((await deps.payments.getUserIdFresh(session.at)) !== session.uid) throw new AdsHttpError(401, "Your session has expired. Sign in again.");
}

async function readPaymentBody(request: Request, deps: AdsDeps): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await deps.readBoundedJson(request, PAYMENT_BODY_MAX_BYTES);
  } catch {
    throw new AdsHttpError(400, "Invalid request.");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new AdsHttpError(400, "Invalid request.");
  return Object.fromEntries(Object.entries(body));
}

async function handleDeposit(request: Request, url: URL, env: AdsEnv, deps: AdsDeps): Promise<Response> {
  requireJson(request);
  const { session, setCookie } = await requireSessionWrite(request, url, env, deps);
  await requireFreshSession(deps, session);
  await rateLimit(deps, session.uid, "deposit");
  const [ipMax, ipWindow] = DEPOSIT_IP_LIMIT;
  if (!(await deps.allowRateLimit(deps.payments.clientIp(request), "ads-deposit-ip", ipWindow, ipMax))) {
    throw new AdsHttpError(429, "Too many requests. Please wait a moment and try again.");
  }

  const body = await readPaymentBody(request, deps);
  const accountId = body.account_id;
  const amountCents = body.amount_cents;
  if (typeof accountId !== "string" || !UUID_RE.test(accountId) || typeof amountCents !== "number" || !Number.isSafeInteger(amountCents)) {
    throw new AdsHttpError(400, "Invalid request.");
  }

  const extra: Record<string, string> = setCookie ? { "Set-Cookie": setCookie } : {};
  const outcome = await startAdsCardDeposit(env, deps.payments, paymentPrincipal(session), { accountId, amountCents });
  if (!outcome.ok) return paymentFailure(deps, outcome, "The payment could not be started. Try again.", extra);
  return jsonResponse(deps, { data: outcome.value }, 200, extra);
}

/** What the Billing page reads before it offers a way to pay: card and bank transfer, per account. */
async function handleBillingMethods(request: Request, url: URL, env: AdsEnv, deps: AdsDeps): Promise<Response> {
  const resolved = await resolveAdsSession(request, env, deps);
  if (!resolved) throw new AdsHttpError(401, "Your session has expired. Sign in again.", true);
  await rateLimit(deps, resolved.session.uid, "read");
  const accountId = url.searchParams.get("account_id");
  if (accountId === null || !UUID_RE.test(accountId)) throw new AdsHttpError(400, "Invalid request.");

  const extra: Record<string, string> = resolved.setCookie ? { "Set-Cookie": resolved.setCookie } : {};
  const outcome = await adsBillingMethods(env, paymentPrincipal(resolved.session), accountId);
  if (!outcome.ok) return paymentFailure(deps, outcome, "The request could not be completed. Try again.", extra);
  return jsonResponse(deps, { data: outcome.value }, 200, extra);
}

/** The advertiser's return from the hosted page: how is my payment? Answered from our own state. */
async function handleConfirm(request: Request, url: URL, env: AdsEnv, deps: AdsDeps): Promise<Response> {
  requireJson(request);
  const { session, setCookie } = await requireSessionWrite(request, url, env, deps);
  await requireFreshSession(deps, session);
  await rateLimit(deps, session.uid, "confirm");

  const body = await readPaymentBody(request, deps);
  const checkoutId = body.checkout_id;
  if (typeof checkoutId !== "string" || !UUID_RE.test(checkoutId)) throw new AdsHttpError(400, "Invalid request.");

  const extra: Record<string, string> = setCookie ? { "Set-Cookie": setCookie } : {};
  const outcome = await confirmAdsCheckout(env, deps.payments, paymentPrincipal(session), checkoutId);
  if (!outcome.ok) return paymentFailure(deps, outcome, "The request could not be completed. Try again.", extra);
  return jsonResponse(deps, { data: outcome.value }, 200, extra);
}

// ── Router ───────────────────────────────────────────────────────────────────────────────

/** On the Ads host, which non-Ads paths may be served at all. */
export function adsHostAllowsPath(pathname: string, method: string): boolean {
  if (pathname.startsWith("/api/ads/")) return true;
  if (method === "GET" && (pathname.startsWith("/api/public/") || pathname.startsWith("/media/"))) return true;
  return false;
}

/**
 * Entry point from worker/index.ts. Returns a Response for every request it owns and null for
 * requests the existing router should handle. Host isolation is enforced here, first:
 *   - on ads.immitrip.com only /api/ads/*, public GET data and /media/* reach the backend;
 *   - on the social hosts /api/ads/* is limited to the SSO start route;
 *   - on the Business host /api/ads/* does not exist at all.
 */
export async function handleAdsRequest(request: Request, url: URL, env: AdsEnv, deps: AdsDeps): Promise<Response | null> {
  const { pathname } = url;
  const surface = surfaceForUrl(url);
  const isBackendPath = pathname.startsWith("/api/") || pathname.startsWith("/private/")
    || pathname.startsWith("/media/") || pathname.startsWith("/shorts-media/") || pathname.startsWith("/story-media/");

  if (surface === "ads" && isBackendPath && !adsHostAllowsPath(pathname, request.method)) {
    return jsonResponse(deps, { error: "Not found." }, 404);
  }
  if (!pathname.startsWith("/api/ads/")) return null;

  try {
    if (surface !== "ads") {
      // The SSO start is the one Ads route on HIMMIH; every other host (Business included) has none.
      if (surface === "social" && pathname === "/api/ads/sso/start" && request.method === "POST") return await handleSsoStart(request, url, env, deps);
      return jsonResponse(deps, { error: "Not found." }, 404);
    }

    if (pathname === "/api/ads/session" && request.method === "GET") return await handleSessionRead(request, env, deps);
    if (pathname === "/api/ads/sso/exchange" && request.method === "POST") return await handleSsoExchange(request, url, env, deps);
    if (pathname === "/api/ads/session/logout" && request.method === "POST") return await handleLogout(request, url, env, deps);
    if (pathname === "/api/ads/creatives/upload" && request.method === "POST") return await handleCreativeUpload(request, url, env, deps);
    if (pathname === "/api/ads/creatives/upload-video" && request.method === "POST") return await handleCreativeVideoUpload(request, url, env, deps);
    if (pathname === "/api/ads/billing/deposit" && request.method === "POST") return await handleDeposit(request, url, env, deps);
    if (pathname === "/api/ads/billing/methods" && request.method === "GET") return await handleBillingMethods(request, url, env, deps);
    if (pathname === "/api/ads/billing/confirm" && request.method === "POST") return await handleConfirm(request, url, env, deps);
    if (pathname === "/api/ads/transfer-evidence" && request.method === "POST") return await handleEvidenceRecord(request, url, env, deps);
    if (pathname === "/api/ads/transfer-evidence/photo" && request.method === "GET") return await handleEvidencePhoto(request, url, env, deps);
    if (pathname === "/api/ads/transfer-evidence/photo/delete" && request.method === "POST") return await handleEvidenceDelete(request, url, env, deps);
    if (pathname.startsWith("/api/ads/rpc/") && request.method === "POST") {
      return await handleRpc(pathname.slice("/api/ads/rpc/".length), request, url, env, deps);
    }
    return jsonResponse(deps, { error: "Not found." }, 404);
  } catch (error) {
    if (error instanceof AdsHttpError) {
      return jsonResponse(deps, { error: error.message }, error.status, error.clearCookie ? { "Set-Cookie": clearSessionCookie() } : {});
    }
    logEvent("ads_unhandled_error", { path: pathname, error: (error as Error)?.name });
    return jsonResponse(deps, { error: "Server error." }, 500);
  }
}
