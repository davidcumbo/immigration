/**
 * HIMMIH Business API — served by the existing `immigration` Worker on business.immitrip.com.
 *
 *   business.immitrip.com/api/biz/*   Business backend (cookie session, CSRF-protected)
 *   immitrip.com/api/biz/sso/start    the one Business route on the social host
 *
 * The prefix is /api/biz/, not /api/business/: HIMMIH (social) already serves
 * /api/business/suggestions for public business pages, and that route must keep working.
 *
 * The same strict-gateway design as HIMMIH Ads (worker/ads/api.ts): every rule about
 * membership, roles, tax IDs and verification lives in the SECURITY DEFINER RPCs
 * (supabase/migrations/*_himmih_business_*.sql), called WITH THE USER'S OWN Business access
 * token so Postgres enforces them exactly as for a direct call. The Worker adds host isolation,
 * the session cookie, CSRF, per-category rate limits and controlled error messages.
 *
 * Bank-transfer evidence (/api/biz/transfer-evidence, /photo, /photo/delete) is worker/transferEvidence.ts, shared with
 * immitrip.com and HIMMIH Ads: the member's location and selfie before a transfer request, and the staff view of it.
 *
 * Card payments for plans and Panfilo.ai credits (/api/biz/billing/card, /methods, /confirm) go through the platform's
 * payments module (worker/billing/payments/business.ts), the HIMMIH Ads deposit pattern: this file authenticates the
 * member (same-origin write, CSRF, a fresh identity check), spends the rate budgets and turns the outcome into a response.
 *
 * Separation from Ads is structural: a different cookie (sealed with a different key), a
 * different grants table with an audience check, a different RPC allowlist. Nothing here can
 * read or act on an Ads session, and the Ads gateway answers 404 to everything on this host.
 *
 * CORS: none. The Business frontend calls these routes same-origin.
 */
import { businessCallbackUrl, expectedBusinessOrigin, isSocialOrigin, surfaceForUrl } from "../ads/hosts";
import {
  HANDOFF_CODE_RE,
  PKCE_CHALLENGE_RE,
  PKCE_VERIFIER_RE,
  mintSeparateSession,
  pkceChallenge,
  randomToken,
  readCookie,
  refreshTokens,
  revokeSession,
  sha256Hex,
} from "../sso/core";
import { BUSINESS_SESSION_COOKIE, businessSessionCodec as codec, type BusinessSession } from "./session";
import { IMAGE_HARD_LIMITS, IMAGE_PROFILES, judgeImage, measureImage, normalizeImage, storedImageType, type ImagesBinding } from "../imageProfile";
import { AD_IMAGE_MAX_BYTES, AdImageError, inspectAdImage } from "../ads/media";
import { formatPromptNow } from "../../src/lib/panfiloText";
import { normalizeUserText } from "../../src/lib/textSecurity";
import type { TurnHistoryMessage } from "../ai/assistant";
import type { ToolRoundsDeps } from "../ai/toolTurn";
import { runAssistantTurn, type AssistantObjectCall, type TextModelDeps } from "../ai/turn";
import { isBusinessPanfiloLanguage } from "./panfilo/prompt";
import { businessToolsFor, runBusinessTool, type BusinessExecutorDeps } from "./panfilo/tools";
import { businessConversationKind, businessPanfiloPlan, type BusinessContext } from "./panfilo/turn";
import { CASE_SESSION_USER_HEADER } from "../panfilo/caseSession";
import { businessConversationId, delegateAgentTurn, runtimeOwnsTurn } from "../panfilo/runtimeTurn";
import { shapeCaseDesk } from "./panfilo/deskView";
import { businessTurnUsage } from "./panfilo/usage";
import { businessCardMethods, confirmBusinessCheckout, startBusinessCardCheckout } from "../billing/payments/business";
import type { CheckoutPrincipal } from "../billing/payments/checkout";
import type { PaymentsDeps, PaymentsEnv } from "../billing/payments/env";
import { isBusinessItemCode, isBusinessPaymentPurpose, type PaymentErrorBody, type PaymentErrorCode } from "../../src/lib/paymentContract";
import {
  TRANSFER_EVIDENCE_BODY_MAX_BYTES, TRANSFER_EVIDENCE_PURPOSES, deleteTransferEvidencePhoto, edgeCountry, recordTransferEvidence,
  streamTransferEvidencePhoto, type EvidenceOutcome,
} from "../transferEvidence";

/** The database variables come from PaymentsEnv (with the payment secrets, read only by worker/billing/payments/). */
export interface BusinessEnv extends PaymentsEnv {
  SIGNING_SECRET: string;
  /** The platform bucket: Business reads private/talent-cv/* and writes partner-offers/*, market-listings/* and org-branding/*; the bank-transfer evidence (private/transfer-evidence/*) only through worker/transferEvidence.ts. */
  MEDIA?: R2Bucket;
  /** Cloudflare Images: re-encodes an uploaded picture (product photo, offer image, logo, cover) that is outside the image profile. */
  IMAGES?: ImagesBinding;
  PANFILO_RUNTIME?: string;
  PANFILO_AI_CHAT_QUEUE?: Queue;
  PANFILO_AI_DOC_QUEUE?: Queue;
  CASE_SESSION?: DurableObjectNamespace;
}

/** Existing, reviewed helpers from worker/index.ts (the same set handed to Ads). */
export interface BusinessDeps {
  securityHeaders: Record<string, string>;
  getUserId(token: string | null): Promise<string | null>;
  getBearerToken(request: Request): string | null;
  allowRateLimit(key: string, kind: string, windowSeconds: number, max: number, cost?: number): Promise<boolean>;
  readBoundedJson<T>(request: Request, maxBytes: number): Promise<T>;
  /** The whole body, refused (RangeError) past `maxBytes` whatever the headers say. */
  readBoundedBody(request: Request, maxBytes: number): Promise<Uint8Array>;
  /** Panfilo.ai for business: absent (Ads, tests), its routes answer 503. */
  panfilo?: BusinessPanfiloDeps;
  /** The card-payment seam (the same object the Ads routes get): the fresh identity check, the clock, the client address. */
  payments: PaymentsDeps;
}

/**
 * What Panfilo.ai for business borrows from worker/index.ts: the journey model chain (the same
 * providers and fallbacks as every Panfilo.ai chat), the member's own object for business
 * conversations, the chat's history budget and the request's waitUntil.
 */
export interface BusinessPanfiloDeps {
  /** The model chain's keys and the assistant object are in place. */
  configured(): boolean;
  /** The member's object holding their Panfilo.ai for business conversations (apart from their journey chats). */
  assistant(userId: string): AssistantObjectCall;
  models(userId: string): Promise<{
    modelId: string;
    callModel: TextModelDeps["callModel"];
    callModelWithTools: ToolRoundsDeps["callModelWithTools"];
    streamRound?: ToolRoundsDeps["streamRound"];
  }>;
  boundHistory(messages: TurnHistoryMessage[]): TurnHistoryMessage[];
  waitUntil(promise: Promise<unknown>): void;
}

const RPC_TIMEOUT_MS = 10_000;
// As Ads: a staff batch of 200 bank-transfer references of up to 140 characters is under 32 KB.
const MAX_RPC_BODY_BYTES = 32 * 1024;

type RateClass = "read" | "write" | "create" | "sensitive" | "invite" | "admin" | "talent_write" | "cv" | "partner_write" | "market_write" | "upload" | "talent_search" | "relocation_write" | "billing" | "panfilo" | "panfilo_burst" | "evidence";

/** [max, windowSeconds] per user per class. */
export const BUSINESS_RATE_LIMITS: Record<RateClass | "sso_start" | "sso_exchange_ip" | "card" | "card_confirm", readonly [number, number]> = {
  read: [300, 60],
  write: [60, 60],
  create: [5, 3600],
  sensitive: [20, 3600],
  invite: [30, 3600],
  admin: [300, 60],
  talent_write: [120, 3600],
  cv: [120, 3600],
  partner_write: [120, 3600],
  // A shop's day: products saved, orders moved. Generous for real work, a ceiling against scripts.
  market_write: [240, 3600],
  upload: [30, 3600],
  // Talents search and profile views: generous for real recruiting, a ceiling against harvesting.
  talent_search: [300, 3600],
  // Relocation cases: a team's working day of edits, notes and checklist ticks.
  relocation_write: [240, 3600],
  // Plans: a transfer request, a cancellation — a handful an hour is plenty.
  billing: [20, 3600],
  // Panfilo.ai for business: questions per member (the organization's caps and credits come on top).
  panfilo: [60, 3600],
  panfilo_burst: [12, 60],
  // Bank-transfer evidence (worker/transferEvidence.ts): the location and selfie before a plan or credits request.
  evidence: [30, 3600],
  sso_start: [20, 600],
  sso_exchange_ip: [30, 600],
  // Card payments: a checkout costs a provider call (the Ads deposit's budgets), a return asks a few times.
  card: [10, 3600],
  card_confirm: [30, 600],
};

/** The complete list of database functions reachable through the Business gateway. */
export const BUSINESS_RPC_ALLOWLIST: Record<string, RateClass> = {
  business_bootstrap: "read",
  // The first-visit guide (migration 20261107190000): the member's own progress, biz_* chapters only.
  business_guide_get: "read",
  business_guide_set: "write",
  business_get_organization: "read",
  business_list_members: "read",
  business_list_audit: "read",
  business_my_pages: "read",
  business_create_organization: "create",
  business_update_organization: "write",
  business_link_page: "write",
  business_update_tax_id: "sensitive",
  business_reveal_tax_id: "sensitive",
  business_close_organization: "sensitive",
  business_invite_member: "invite",
  business_respond_invitation: "write",
  business_revoke_invitation: "write",
  business_set_member_role: "write",
  business_leave_organization: "write",
  business_request_verification: "write",
  business_set_preferences: "write",
  // Settings › Acessibilidade on the account (20261107200000): the caller's own row only.
  business_set_accessibility: "write",
  business_talent_summary: "read",
  business_talent_list_jobs: "read",
  business_talent_get_job: "read",
  business_talent_list_applications: "read",
  business_talent_get_application: "read",
  business_talent_application_profile: "read",
  business_talent_search: "talent_search",
  business_talent_view_profile: "talent_search",
  business_talent_save_job: "talent_write",
  business_talent_set_job_status: "talent_write",
  business_talent_reopen_job: "talent_write",
  business_talent_move_application: "write",
  business_talent_add_note: "write",
  business_talent_schedule_interview: "talent_write",
  business_talent_cancel_interview: "write",
  // HIMMIH Ads integration (aggregates and linking only; Ads keeps its own data and roles).
  business_ads_overview: "read",
  business_ads_promote_targets: "read",
  business_ads_link_account: "write",
  business_ads_unlink_account: "write",
  // Panfilo.ai draft campaign on a linked Ads account (never published from Business).
  business_ads_save_campaign_draft: "write",
  // business_ads_can_upload_creative is Worker-only (panfilo/media), like market/partner/org can_upload.
  business_ads_list_creatives: "read",
  business_ads_list_campaigns: "read",
  business_ads_list_ads: "read",
  business_ads_get_campaign: "read",
  business_ads_save_creative: "write",
  business_ads_attach_creatives: "write",
  business_ads_submit_campaign: "write",
  business_ads_list_ad_sets: "read",
  business_ads_list_leads: "read",
  business_ads_report: "read",
  business_ads_billing_overview: "read",
  business_ads_list_members: "read",
  business_ads_account_summary: "read",
  business_ads_set_campaign_paused: "write",
  business_ads_withdraw_campaign: "write",
  business_ads_change_campaign_budget: "write",
  business_ads_update_campaign: "write",
  business_ads_update_creative: "write",
  business_ads_request_verification: "write",
  // HIMMIH Partners V1.
  business_partner_overview: "read",
  business_partner_list_offers: "read",
  business_partner_apply: "partner_write",
  business_partner_save_offer: "partner_write",
  business_partner_offer_action: "partner_write",
  business_admin_partner_queue: "admin",
  business_admin_review_partner: "admin",
  business_admin_review_offer: "admin",
  // HIMMIH BUY: the organization's shop (products, stock, orders).
  business_market_summary: "read",
  business_market_list_listings: "read",
  business_market_get_listing: "read",
  business_market_save_listing: "market_write",
  business_market_set_listing_status: "market_write",
  business_market_list_orders: "read",
  business_market_get_order: "read",
  business_market_set_order_status: "market_write",
  business_market_add_order_note: "market_write",
  // The organization's page on HIMMIH: its logo and cover (the pictures arrive via /api/biz/org/image).
  business_set_org_branding: "write",
  // Relocation (HIMMIH Business product): employee relocation cases (20261022110000_himmih_business_relocation.sql).
  business_relocation_summary: "read",
  business_relocation_list_cases: "read",
  business_relocation_get_case: "read",
  business_relocation_save_case: "relocation_write",
  business_relocation_set_stage: "relocation_write",
  business_relocation_set_status: "relocation_write",
  business_relocation_save_task: "relocation_write",
  business_relocation_set_task_status: "relocation_write",
  business_relocation_add_note: "relocation_write",
  // Inviting a person by username / user id is bounded like a team invitation.
  business_relocation_invite_employee: "invite",
  business_relocation_open_from_person: "invite",
  business_relocation_unlink_employee: "write",
  business_relocation_search_people: "read",
  // Plans (20261106160000_himmih_business_plans.sql): what every member reads, and paying by transfer.
  business_plan_status: "read",
  business_plan_overview: "read",
  business_plan_request_transfer: "billing",
  business_plan_cancel_request: "billing",
  business_admin_plans: "admin",
  business_admin_save_plan: "admin",
  business_admin_set_plan_settings: "admin",
  business_admin_review_plan_request: "admin",
  business_admin_grant_plan: "admin",
  business_admin_end_plan: "admin",
  business_admin_find_organizations: "admin",
  // Panfilo.ai for business (20261106160100_himmih_business_panfilo.sql): the page's state, and buying
  // credits by transfer. Turns and what the assistant reads have routes of their own (/api/biz/panfilo/*)
  // and are never reachable through this gateway.
  business_panfilo_status: "read",
  // Case desk (/panfilo/cases): org-scoped lists and HITL — never the social Supabase client.
  business_panfilo_list_cases: "read",
  business_panfilo_list_approvals: "read",
  business_panfilo_decide_approval: "write",
  business_panfilo_execute_approved: "write",
  business_credit_request_transfer: "billing",
  business_credit_cancel_request: "billing",
  business_admin_panfilo: "admin",
  business_admin_save_credit_pack: "admin",
  business_admin_set_plan_ai: "admin",
  business_admin_review_credit_request: "admin",
  business_admin_grant_credits: "admin",
  // The evidence of the HB-/HC- references the staff queues show (the database answers Business staff only, and records it).
  business_admin_transfer_evidence: "admin",
  // Audience insights (20261106160200_himmih_business_audience.sql): staff read the snapshot's state and
  // may refresh it; organizations read the groups only through Panfilo.ai's tool, never this gateway.
  business_admin_audience: "admin",
  business_admin_audience_refresh: "admin",
  business_admin_queue: "admin",
  business_admin_verification_detail: "admin",
  business_admin_review_verification: "admin",
  business_admin_set_status: "admin",
  business_admin_update_setting: "admin",
};

/** Service-role functions the Business Worker may call — and nothing else with that key. */
const BUSINESS_SERVICE_RPCS = new Set(["platform_sso_redeem", "ads_register_media_asset"]);

class BusinessHttpError extends Error {
  constructor(readonly status: number, message: string, readonly clearCookie = false) {
    super(message);
  }
}

function logEvent(msg: string, fields: Record<string, unknown> = {}): void {
  // Structured, payload-free: ids and outcomes only, never tokens, tax IDs, e-mails or bodies.
  console.log(JSON.stringify({ msg, ...fields }));
}

function jsonResponse(deps: BusinessDeps, data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...deps.securityHeaders, ...extra },
  });
}

async function userRpc(env: BusinessEnv, token: string, fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: any }> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, apikey: env.SUPABASE_ANON_KEY },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });
  const data = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, data };
}

async function businessServiceRpc(env: BusinessEnv, fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: any }> {
  if (!BUSINESS_SERVICE_RPCS.has(fn)) throw new Error(`business service rpc not allowed: ${fn}`);
  if (!env.SUPABASE_SERVICE_ROLE_KEY) throw new BusinessHttpError(503, "HIMMIH Business is not configured yet.");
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
  if (!response.ok) logEvent("business_service_rpc_failed", { fn, status: response.status, code: data?.code });
  return { ok: response.ok, status: response.status, data };
}

/**
 * Only messages the Business migrations authored ("business: …") reach the browser; anything
 * else becomes a generic message, so no constraint name, SQL or internal detail leaks.
 */
export function mapBusinessRpcError(status: number, data: any): { status: number; error: string } {
  const code: string = typeof data?.code === "string" ? data.code : "";
  const message: string = typeof data?.message === "string" ? data.message : "";
  const own = message.startsWith("business: ") ? message.slice(10).slice(0, 300) : null;
  const byCode: Record<string, number> = {
    "42501": 403, P0002: 404, "22023": 400, "22001": 400, "23514": 400, "22P02": 400, "23505": 409, "40001": 409, "54000": 429,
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
  session: BusinessSession;
  setCookie?: string;
}

export async function resolveBusinessSession(request: Request, env: BusinessEnv, deps: BusinessDeps): Promise<ResolvedSession | null> {
  const raw = readCookie(request.headers.get("Cookie"), BUSINESS_SESSION_COOKIE);
  const session = await codec.open(raw, env.SIGNING_SECRET);
  if (!session) return null;
  const now = Math.floor(Date.now() / 1000);
  let setCookie: string | undefined;
  if (session.exp - 60 <= now) {
    const refreshed = await refreshTokens(env, session.rt);
    if (!refreshed) return null;
    session.at = refreshed.at;
    session.rt = refreshed.rt;
    session.exp = refreshed.exp;
    setCookie = codec.cookie(await codec.seal(session, env.SIGNING_SECRET), session.abs - now);
  }
  // Same revocation/ban check every authenticated route uses.
  const uid = await deps.getUserId(session.at);
  if (!uid || uid !== session.uid) return null;
  return { session, setCookie };
}

function requireSameOriginWrite(request: Request, url: URL): void {
  const origin = request.headers.get("Origin");
  if (origin !== expectedBusinessOrigin(url)) throw new BusinessHttpError(403, "Request origin not allowed.");
  const site = request.headers.get("Sec-Fetch-Site");
  if (site && site !== "same-origin") throw new BusinessHttpError(403, "Request origin not allowed.");
}

function requireJson(request: Request): void {
  const type = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") throw new BusinessHttpError(415, "Expected JSON.");
}

async function requireSessionWrite(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<ResolvedSession> {
  requireSameOriginWrite(request, url);
  const resolved = await resolveBusinessSession(request, env, deps);
  if (!resolved) throw new BusinessHttpError(401, "Your session has expired. Sign in again.", true);
  if (!(await codec.csrfTokenValid(resolved.session, request.headers.get("X-CSRF-Token"), env.SIGNING_SECRET))) {
    throw new BusinessHttpError(403, "Security check failed. Reload the page and try again.");
  }
  return resolved;
}

async function rateLimit(deps: BusinessDeps, userKey: string, cls: keyof typeof BUSINESS_RATE_LIMITS): Promise<void> {
  const [max, windowSeconds] = BUSINESS_RATE_LIMITS[cls];
  if (!(await deps.allowRateLimit(userKey, `business-${cls}`, windowSeconds, max))) {
    throw new BusinessHttpError(429, "Too many requests. Please wait a moment and try again.");
  }
}

async function readSmallJson<T>(request: Request, deps: BusinessDeps, maxBytes: number): Promise<T> {
  try {
    return await deps.readBoundedJson<T>(request, maxBytes);
  } catch (error) {
    throw new BusinessHttpError(error instanceof RangeError ? 413 : 400, error instanceof RangeError ? "Request too large." : "Invalid request.");
  }
}

// ── SSO handoff ──────────────────────────────────────────────────────────────────────────

/** immitrip.com: the signed-in HIMMIH tab asks for a one-time Business handoff code. */
async function handleSsoStart(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  if (!isSocialOrigin(request.headers.get("Origin"), url)) throw new BusinessHttpError(403, "Request origin not allowed.");
  requireJson(request);
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId || !token) throw new BusinessHttpError(401, "Sign in to HIMMIH first.");
  await rateLimit(deps, userId, "sso_start");

  const body = await readSmallJson<{ challenge?: unknown }>(request, deps, 1024);
  if (typeof body?.challenge !== "string" || !PKCE_CHALLENGE_RE.test(body.challenge)) {
    throw new BusinessHttpError(400, "Invalid request.");
  }
  const code = randomToken(32);
  const result = await userRpc(env, token, "platform_sso_issue", {
    p_audience: "business",
    p_code_hash: await sha256Hex(code),
    p_challenge: body.challenge,
  });
  if (!result.ok) {
    const mapped = mapBusinessRpcError(result.status, result.data);
    throw new BusinessHttpError(mapped.status, mapped.error);
  }
  logEvent("business_sso_issued", { user: userId });
  // A constant destination; only the code travels, in the URL fragment.
  return jsonResponse(deps, { callback_url: businessCallbackUrl(url), code, expires_in: 60 });
}

/** business.immitrip.com: the Business tab redeems the code with its PKCE verifier. */
async function handleSsoExchange(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  requireSameOriginWrite(request, url);
  requireJson(request);
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  await rateLimit(deps, `ip:${ip}`, "sso_exchange_ip");
  if (!env.SUPABASE_SERVICE_ROLE_KEY) throw new BusinessHttpError(503, "HIMMIH Business is not configured yet.");

  const body = await readSmallJson<{ code?: unknown; verifier?: unknown }>(request, deps, 1024);
  if (typeof body?.code !== "string" || !HANDOFF_CODE_RE.test(body.code)
      || typeof body?.verifier !== "string" || !PKCE_VERIFIER_RE.test(body.verifier)) {
    throw new BusinessHttpError(400, "Invalid request.");
  }

  const expired = new BusinessHttpError(400, "This sign-in link has expired. Start again from HIMMIH.");
  const redeemed = await businessServiceRpc(env, "platform_sso_redeem", {
    p_audience: "business",
    p_code_hash: await sha256Hex(body.code),
    p_verifier_challenge: await pkceChallenge(body.verifier),
  });
  const userId: string | undefined = redeemed.data?.user_id;
  const email: string | undefined = redeemed.data?.email;
  if (!redeemed.ok || !userId || !email) {
    logEvent("business_sso_exchange_refused");
    throw expired;
  }
  const minted = await mintSeparateSession(env, userId, email, (stage, status) => logEvent("business_sso_mint_failed", { stage, status }));
  if (!minted) throw expired;
  const session = codec.create(userId, minted.at, minted.rt, minted.exp);
  logEvent("business_sso_exchanged", { user: userId });
  return jsonResponse(deps, { ok: true }, 200, {
    "Set-Cookie": codec.cookie(await codec.seal(session, env.SIGNING_SECRET), codec.maxAgeSeconds),
  });
}

async function handleSessionRead(request: Request, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  const resolved = await resolveBusinessSession(request, env, deps);
  if (!resolved) {
    const hadCookie = readCookie(request.headers.get("Cookie"), BUSINESS_SESSION_COOKIE) !== null;
    return jsonResponse(deps, { authenticated: false }, 200, hadCookie ? { "Set-Cookie": codec.clearCookie() } : {});
  }
  return jsonResponse(
    deps,
    { authenticated: true, user_id: resolved.session.uid, csrf_token: await codec.csrfTokenFor(resolved.session, env.SIGNING_SECRET) },
    200,
    resolved.setCookie ? { "Set-Cookie": resolved.setCookie } : {},
  );
}

async function handleLogout(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  requireSameOriginWrite(request, url);
  const resolved = await resolveBusinessSession(request, env, deps);
  if (resolved) {
    if (!(await codec.csrfTokenValid(resolved.session, request.headers.get("X-CSRF-Token"), env.SIGNING_SECRET))) {
      throw new BusinessHttpError(403, "Security check failed. Reload the page and try again.");
    }
    await revokeSession(env, resolved.session.at);
  }
  return jsonResponse(deps, { ok: true }, 200, { "Set-Cookie": codec.clearCookie() });
}

// ── RPC gateway ──────────────────────────────────────────────────────────────────────────

/**
 * Where the network says a new organization is being created from: Cloudflare's own edge
 * geolocation of this request (country, city). Whatever the browser sent under these names is
 * replaced, so the value staff see beside the device's GPS fix comes from the gateway.
 */
export function withNetworkLocation(request: Request, args: Record<string, unknown>): Record<string, unknown> {
  const cf = (request as { cf?: { country?: unknown; city?: unknown } }).cf;
  const country = typeof cf?.country === "string" && /^[A-Z]{2}$/.test(cf.country) ? cf.country : null;
  const city = typeof cf?.city === "string" ? cf.city.slice(0, 120) : null;
  return { ...args, p_network_country: country, p_network_city: city };
}

async function handleRpc(name: string, request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  const cls = Object.prototype.hasOwnProperty.call(BUSINESS_RPC_ALLOWLIST, name) ? BUSINESS_RPC_ALLOWLIST[name] : undefined;
  if (!cls) throw new BusinessHttpError(404, "Not found.");
  requireJson(request);
  const { session, setCookie } = await requireSessionWrite(request, url, env, deps);
  await rateLimit(deps, session.uid, cls);

  const args = await readSmallJson<unknown>(request, deps, MAX_RPC_BODY_BYTES);
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new BusinessHttpError(400, "Invalid request.");
  for (const key of Object.keys(args)) {
    if (!/^p_[a-z_]{1,40}$/.test(key)) throw new BusinessHttpError(400, "Invalid request.");
  }

  const params = name === "business_create_organization" ? withNetworkLocation(request, args as Record<string, unknown>) : args as Record<string, unknown>;
  const result = await userRpc(env, session.at, name, params);
  const extra: Record<string, string> = setCookie ? { "Set-Cookie": setCookie } : {};
  if (!result.ok) {
    const mapped = mapBusinessRpcError(result.status, result.data);
    if (mapped.status >= 500) logEvent("business_rpc_failed", { fn: name, status: result.status, code: result.data?.code });
    return jsonResponse(deps, { error: mapped.error }, mapped.status, extra);
  }
  return jsonResponse(deps, { data: result.data }, 200, extra);
}

// ── Panfilo.ai for business (worker/business/panfilo/) ───────────────────────────────────

/** A question's length, as in the member's chat (worker/ai/validation.ts AI_LIMITS.messageMaxChars is far larger: a business question is not a document). */
const PANFILO_MESSAGE_MAX_CHARS = 8_000;
const PANFILO_HISTORY_READ_LIMIT = "80";

function panfiloDeps(deps: BusinessDeps): BusinessPanfiloDeps {
  if (!deps.panfilo || !deps.panfilo.configured()) throw new BusinessHttpError(503, "Panfilo.ai is not available right now.");
  return deps.panfilo;
}

function requireUuid(value: unknown): string {
  if (typeof value !== "string" || !UUID_RE.test(value)) throw new BusinessHttpError(400, "Invalid request.");
  return value.toLowerCase();
}

/**
 * What the assistant reads about the organization for this member (business_panfilo_context): its
 * call is also the access check — role, the switch, the account, the plan — so a turn the member may
 * not have is refused with the database's own words before any lock, money or model.
 */
async function panfiloContext(env: BusinessEnv, session: BusinessSession, orgId: string): Promise<BusinessContext> {
  const result = await userRpc(env, session.at, "business_panfilo_context", { p_org_id: orgId });
  if (!result.ok) {
    const mapped = mapBusinessRpcError(result.status, result.data);
    if (mapped.status >= 500) logEvent("business_panfilo_context_failed", { status: result.status, code: result.data?.code });
    throw new BusinessHttpError(mapped.status, mapped.error);
  }
  if (!result.data || typeof result.data !== "object" || Array.isArray(result.data)) throw new BusinessHttpError(502, "The request could not be completed. Try again.");
  return result.data as BusinessContext;
}

function panfiloExecutor(env: BusinessEnv, deps: BusinessDeps, session: BusinessSession, orgId: string, language: string, context: BusinessContext): BusinessExecutorDeps {
  return {
    tools: { orgId, userId: session.uid, language, rpc: (fn, args) => userRpc(env, session.at, fn, args) },
    secret: env.SIGNING_SECRET,
    now: () => Date.now(),
    allowRate: (kind) => deps.allowRateLimit(session.uid, `business-panfilo-tool-${kind}`, 60, kind === "read" ? 60 : 10),
    offered: new Set(businessToolsFor(context.products_on).map((tool) => tool.name)),
  };
}

/**
 * POST /api/biz/panfilo/turn {org_id, message, language, clientDateTime?, clientTimeZone?, clientMessageId?}
 * — one turn of Panfilo.ai for business, streamed in the protocol every Panfilo.ai chat speaks
 * (worker/ai/turn.ts). The browser sends the question only; the prompt, the history and the money
 * are the server's — the money on the organization's allowance.
 */
/** POST /api/biz/panfilo/desk {org_id} — inbox and productivity. Never a visa probability or a revenue figure. */
async function handlePanfiloDesk(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  requireJson(request);
  const { session, setCookie } = await requireSessionWrite(request, url, env, deps);
  const body = await readSmallJson<{ org_id?: unknown }>(request, deps, 8 * 1024);
  const orgId = requireUuid(body?.org_id);
  const cookie: Record<string, string> = setCookie ? { "Set-Cookie": setCookie } : {};
  const result = await userRpc(env, session.at, "business_panfilo_desk", { p_org_id: orgId });
  if (!result.ok) {
    if (result.status === 404) return jsonResponse(deps, { data: { available: false } }, 200, cookie);
    const mapped = mapBusinessRpcError(result.status, result.data);
    return jsonResponse(deps, { error: mapped.error }, mapped.status, cookie);
  }
  return jsonResponse(deps, { data: shapeCaseDesk(result.data) }, 200, cookie);
}

/**
 * GET /api/biz/panfilo/stream?caseId= — the Business cookie cannot call the social bearer stream.
 * The member must already be able to read that case. The object only forwards events.
 */
async function handlePanfiloStream(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  const resolved = await resolveBusinessSession(request, env, deps);
  if (!resolved) throw new BusinessHttpError(401, "Your session has expired. Sign in again.", true);
  const site = request.headers.get("Sec-Fetch-Site");
  if (site && site !== "same-origin") throw new BusinessHttpError(403, "Request origin not allowed.");
  await rateLimit(deps, resolved.session.uid, "panfilo_burst");
  const caseId = requireUuid(url.searchParams.get("caseId"));
  if (!env.CASE_SESSION) throw new BusinessHttpError(503, "The request could not be completed. Try again.");
  const visible = await fetch(
    `${env.SUPABASE_URL}/rest/v1/panfilo_cases?id=eq.${caseId}&select=id`,
    {
      headers: {
        authorization: `Bearer ${resolved.session.at}`,
        apikey: env.SUPABASE_ANON_KEY,
        accept: "application/json",
      },
    },
  );
  const rows = visible.ok ? await visible.json().catch(() => null) : null;
  if (!Array.isArray(rows) || rows.length !== 1) throw new BusinessHttpError(404, "Not found.");
  const stub = env.CASE_SESSION.get(env.CASE_SESSION.idFromName(`case:${caseId}`));
  const upstream = await stub.fetch("https://panfilo.internal/stream", {
    method: "GET",
    headers: { [CASE_SESSION_USER_HEADER]: resolved.session.uid },
  });
  const cookie: Record<string, string> = resolved.setCookie ? { "Set-Cookie": resolved.setCookie } : {};
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "Content-Type": upstream.headers.get("content-type") || "text/event-stream",
      "Cache-Control": "no-store",
      ...deps.securityHeaders,
      ...cookie,
    },
  });
}

async function handlePanfiloTurn(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  requireJson(request);
  const { session, setCookie } = await requireSessionWrite(request, url, env, deps);
  const panfilo = panfiloDeps(deps);
  await rateLimit(deps, session.uid, "panfilo_burst");
  await rateLimit(deps, session.uid, "panfilo");

  const body = await readSmallJson<{
    org_id?: unknown; message?: unknown; language?: unknown; clientDateTime?: unknown; clientTimeZone?: unknown; clientMessageId?: unknown;
  }>(request, deps, 64 * 1024);
  const orgId = requireUuid(body?.org_id);
  const message = normalizeUserText(typeof body?.message === "string" ? body.message : "", PANFILO_MESSAGE_MAX_CHARS);
  if (!message.trim()) throw new BusinessHttpError(400, "Invalid request.");
  const language = isBusinessPanfiloLanguage(body?.language) ? body.language : "en";
  const clientDateTime = typeof body?.clientDateTime === "string" ? normalizeUserText(body.clientDateTime, 100) : null;
  const clientTimeZone = typeof body?.clientTimeZone === "string" ? normalizeUserText(body.clientTimeZone, 100) : null;
  const clientMessageId = typeof body?.clientMessageId === "string" ? body.clientMessageId : null;
  if (runtimeOwnsTurn(env)) {
    return delegateAgentTurn({
      env,
      token: session.at,
      userId: session.uid,
      message,
      agent: "business_agent",
      conversationId: businessConversationId(orgId),
      clientMessageId,
      orgId,
    });
  }

  const context = await panfiloContext(env, session, orgId);
  const models = await panfilo.models(session.uid);
  const executor = panfiloExecutor(env, deps, session, orgId, language, context);
  const cookie: Record<string, string> = setCookie ? { "Set-Cookie": setCookie } : {};
  const error = (status: number, message: string, headers: Record<string, string> = {}, code?: string) =>
    jsonResponse(deps, code ? { error: message, code } : { error: message }, status, { ...cookie, ...headers });

  const plan = businessPanfiloPlan({ language, now: formatPromptNow(clientDateTime, clientTimeZone, language), orgId }, {
    ...models,
    boundHistory: panfilo.boundHistory,
    error: (status, text) => error(status, text),
    context,
    runTool: (name, args) => runBusinessTool({ name, args }, executor),
  });
  logEvent("business_panfilo_turn", { user: session.uid, org: orgId });
  return runAssistantTurn(message, plan, {
    assistant: panfilo.assistant(session.uid),
    usage: businessTurnUsage(orgId, (fn, args) => userRpc(env, session.at, fn, args)),
    // The page writes the notice from `limit` in its own language (src/business/panfilo/).
    limitResponse: (limit) => {
      const retryAfter = limit.resetsAt ? Math.max(1, Math.ceil((new Date(limit.resetsAt).getTime() - Date.now()) / 1000)) : null;
      return jsonResponse(deps, { error: "The Panfilo.ai allowance of this organization is used up.", limit }, 429, {
        ...cookie,
        ...(retryAfter && Number.isFinite(retryAfter) ? { "Retry-After": String(retryAfter) } : {}),
      });
    },
    error,
    sseHeaders: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive", ...deps.securityHeaders, ...cookie },
    complianceMessage: "Complete the pending account verification on HIMMIH first.",
    waitUntil: (promise) => panfilo.waitUntil(promise),
  }, clientMessageId);
}

/**
 * POST /api/biz/panfilo/conversation {org_id} — the page in one request: whether Panfilo.ai is open for
 * this member here, the organization's allowance, the packs on sale and a transfer waiting
 * (business_panfilo_status), and the member's own conversation for this organization.
 */
async function handlePanfiloConversation(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  requireJson(request);
  const { session, setCookie } = await requireSessionWrite(request, url, env, deps);
  await rateLimit(deps, session.uid, "read");
  const body = await readSmallJson<{ org_id?: unknown }>(request, deps, 1024);
  const orgId = requireUuid(body?.org_id);
  const cookie: Record<string, string> = setCookie ? { "Set-Cookie": setCookie } : {};

  const status = await userRpc(env, session.at, "business_panfilo_status", { p_org_id: orgId });
  if (!status.ok) {
    const mapped = mapBusinessRpcError(status.status, status.data);
    return jsonResponse(deps, { error: mapped.error }, mapped.status, cookie);
  }
  const open = status.data?.enabled === true && status.data?.can_use === true && status.data?.planned === true;
  let conversation: unknown = null;
  if (open && deps.panfilo?.configured()) {
    const response = await deps.panfilo.assistant(session.uid)("/conversation/by-kind", {
      params: { kind: businessConversationKind(orgId), limit: PANFILO_HISTORY_READ_LIMIT },
    }).catch(() => null);
    const read = response?.ok ? await response.json<{ status?: string; conversation?: unknown }>().catch(() => null) : null;
    if (!read || read.status !== "ok") return jsonResponse(deps, { error: "Panfilo.ai is not available right now." }, 503, cookie);
    conversation = read.conversation ?? null;
  }
  return jsonResponse(deps, { data: { status: status.data, conversation, available: !!deps.panfilo?.configured() } }, 200, cookie);
}

/** POST /api/biz/panfilo/reset {conversation_id} — "New conversation": the member's own conversation goes, in their own object. */
async function handlePanfiloReset(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  requireJson(request);
  const { session, setCookie } = await requireSessionWrite(request, url, env, deps);
  const panfilo = panfiloDeps(deps);
  await rateLimit(deps, session.uid, "write");
  const body = await readSmallJson<{ conversation_id?: unknown }>(request, deps, 1024);
  const conversationId = requireUuid(body?.conversation_id);
  const response = await panfilo.assistant(session.uid)("/conversation/delete", { method: "POST", params: { id: conversationId } }).catch(() => null);
  if (!response?.ok) throw new BusinessHttpError(503, "Panfilo.ai is not available right now.");
  return jsonResponse(deps, { data: { ok: true } }, 200, setCookie ? { "Set-Cookie": setCookie } : {});
}

/**
 * POST /api/biz/panfilo/tool {org_id, tool, args, confirmToken, language?} — the card the member
 * confirmed: the same executor as the turn, so it runs only with the token minted for this member,
 * this organization and these exact arguments.
 */
async function handlePanfiloTool(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  requireJson(request);
  const { session, setCookie } = await requireSessionWrite(request, url, env, deps);
  await rateLimit(deps, session.uid, "write");
  const body = await readSmallJson<{ org_id?: unknown; tool?: unknown; args?: unknown; confirmToken?: unknown; language?: unknown }>(request, deps, 32 * 1024);
  const orgId = requireUuid(body?.org_id);
  const language = isBusinessPanfiloLanguage(body?.language) ? body.language : "en";
  const context = await panfiloContext(env, session, orgId);
  const outcome = await runBusinessTool({ name: body?.tool, args: body?.args ?? {}, confirmToken: body?.confirmToken }, panfiloExecutor(env, deps, session, orgId, language, context));
  // Tool outcomes travel in `{ data }` (including status:"error"). Keep those on 200 so the
  // card can show data.message; HTTP 4xx/5xx without a top-level `error` became a generic toast.
  const status = outcome.status === "ok" || outcome.status === "confirmation_required" || outcome.status === "error" ? 200
    : outcome.status === "refused" ? (outcome.code === "rate_limited" ? 429 : outcome.code === "unknown_tool" ? 404 : 400)
    : 503;
  if (outcome.status === "ok") logEvent("business_panfilo_tool_confirmed", { user: session.uid, org: orgId, tool: outcome.name });
  return jsonResponse(deps, { data: outcome }, status, setCookie ? { "Set-Cookie": setCookie } : {});
}

// ── HIMMIH Talent: a candidate's CV, streamed to a reviewer ──────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CV_KEY_RE = /^private\/talent-cv\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.pdf$/;

/**
 * GET /api/biz/talent/cv?org=…&application=… — the database decides (business_talent_cv_key,
 * with the reviewer's own token: Talent review role in THAT organization, application in THAT
 * organization) and records the access on the application's history; the Worker only streams
 * the object it was told. Always a download, never rendered: a PDF is untrusted content.
 */
async function handleTalentCv(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  const site = request.headers.get("Sec-Fetch-Site");
  if (site && site !== "same-origin") throw new BusinessHttpError(403, "Request origin not allowed.");
  const resolved = await resolveBusinessSession(request, env, deps);
  if (!resolved) throw new BusinessHttpError(401, "Your session has expired. Sign in again.", true);
  await rateLimit(deps, resolved.session.uid, "cv");
  const org = url.searchParams.get("org") || "";
  const application = url.searchParams.get("application") || "";
  if (!UUID_RE.test(org) || !UUID_RE.test(application)) throw new BusinessHttpError(400, "Invalid request.");
  if (!env.MEDIA) throw new BusinessHttpError(503, "HIMMIH Business is not configured yet.");

  const result = await userRpc(env, resolved.session.at, "business_talent_cv_key", { p_org_id: org, p_application_id: application });
  if (!result.ok) {
    const mapped = mapBusinessRpcError(result.status, result.data);
    throw new BusinessHttpError(mapped.status, mapped.error);
  }
  const key = typeof result.data === "string" ? result.data : "";
  if (!CV_KEY_RE.test(key)) throw new BusinessHttpError(404, "Not found.");
  const object = await env.MEDIA.get(key);
  if (!object) throw new BusinessHttpError(404, "Not found.");
  logEvent("business_talent_cv_streamed", { user: resolved.session.uid, application });
  return new Response(object.body, {
    status: 200,
    headers: {
      ...deps.securityHeaders,
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="cv.pdf"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      ...(resolved.setCookie ? { "Set-Cookie": resolved.setCookie } : {}),
    },
  });
}

// ── Bank-transfer evidence (worker/transferEvidence.ts) ─────────────────────────────────

function evidenceResponse(deps: BusinessDeps, outcome: EvidenceOutcome, setCookie?: string): Response {
  return jsonResponse(deps, outcome.body, outcome.status, setCookie ? { "Set-Cookie": setCookie } : {});
}

/** POST /api/biz/transfer-evidence (multipart): the member's location and selfie, just before an HB-/HC- request. */
async function handleEvidenceRecord(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  const { session, setCookie } = await requireSessionWrite(request, url, env, deps);
  await rateLimit(deps, session.uid, "evidence");
  let form: FormData;
  try {
    const body = await deps.readBoundedBody(request, TRANSFER_EVIDENCE_BODY_MAX_BYTES);
    form = await new Response(body, { headers: { "Content-Type": request.headers.get("Content-Type") || "" } }).formData();
  } catch (error) {
    throw new BusinessHttpError(error instanceof RangeError ? 413 : 400, error instanceof RangeError ? "Request too large." : "Invalid request.");
  }
  const outcome = await recordTransferEvidence({
    env, userId: session.uid, form, allowed: TRANSFER_EVIDENCE_PURPOSES.business,
    networkCountry: edgeCountry(request), userAgent: request.headers.get("User-Agent"),
  });
  return evidenceResponse(deps, outcome, setCookie);
}

/** GET /api/biz/transfer-evidence/photo?id=… — one selfie, for Business staff (the database decides and records it). */
async function handleEvidencePhoto(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  const site = request.headers.get("Sec-Fetch-Site");
  if (site && site !== "same-origin") throw new BusinessHttpError(403, "Request origin not allowed.");
  const resolved = await resolveBusinessSession(request, env, deps);
  if (!resolved) throw new BusinessHttpError(401, "Your session has expired. Sign in again.", true);
  await rateLimit(deps, resolved.session.uid, "admin");
  const result = await streamTransferEvidencePhoto(env, (fn, args) => userRpc(env, resolved.session.at, fn, args), url.searchParams.get("id") || "", deps.securityHeaders);
  if (!(result instanceof Response)) return evidenceResponse(deps, result, resolved.setCookie);
  if (resolved.setCookie) result.headers.set("Set-Cookie", resolved.setCookie);
  return result;
}

/** POST /api/biz/transfer-evidence/photo/delete { id } — Business staff delete a selfie. */
async function handleEvidenceDelete(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  requireJson(request);
  const { session, setCookie } = await requireSessionWrite(request, url, env, deps);
  await rateLimit(deps, session.uid, "admin");
  const body = await readSmallJson<{ id?: unknown }>(request, deps, 1024);
  return evidenceResponse(deps, await deleteTransferEvidencePhoto(env, (fn, args) => userRpc(env, session.at, fn, args), body?.id), setCookie);
}

// ── Uploads ──────────────────────────────────────────────────────────────────────────────

/**
 * The "file" field of a multipart body read through the bounded reader: the bytes are counted
 * as they arrive, so a body larger than `maxBytes` is refused whatever Content-Length claimed.
 */
async function readUploadedFile(request: Request, deps: BusinessDeps, maxBytes: number): Promise<unknown> {
  let body: Uint8Array;
  try {
    body = await deps.readBoundedBody(request, maxBytes);
  } catch (error) {
    throw new BusinessHttpError(error instanceof RangeError ? 413 : 400, error instanceof RangeError ? "Request too large." : "Invalid request.");
  }
  try {
    const form = await new Response(body, { headers: { "Content-Type": request.headers.get("Content-Type") || "" } }).formData();
    return form.get("file");
  } catch {
    throw new BusinessHttpError(400, "Invalid request.");
  }
}

// ── Measured pictures: HIMMIH BUY product photos, HIMMIH Partners offer images, and the ──────
// ── organization's logo and cover ─────────────────────────────────────────────────────────

const MEASURED_IMAGE_MESSAGE = "Choose a JPEG, PNG or WebP image of 15 MB or less.";
/**
 * Bytes a member may upload through these routes per day, all organizations and routes together
 * (the per-upload ceiling is IMAGE_HARD_LIMITS.MAX_INPUT_BYTES; what is stored is at most the profile's 2 MB).
 */
const MEASURED_UPLOAD_DAILY_BYTES = 200 * 1024 * 1024;

interface MeasuredImageRoute {
  /** The database function that decides whether the caller may store this picture for the organization. */
  permission: "business_market_can_upload" | "business_org_can_brand" | "business_partner_can_upload" | "business_ads_can_upload_creative";
  /** Where it lands for org pictures; Ads creatives use `ads/<account>/…` instead. */
  prefix: "market-listings" | "org-branding" | "partner-offers" | "ads";
  event: string;
  /** Ads creative: also needs `account` query param; runs inspectAdImage and registers the asset. */
  adsCreative?: boolean;
}

/**
 * POST /api/biz/partners/image?org=… (multipart, field "file") — an image for an offer of an APPROVED
 * partner; business_partner_save_offer accepts only partner-offers/<org>/<uuid>.(jpg|png|webp) for it.
 */
function handlePartnerImage(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  return storeMeasuredImage(request, url, env, deps, { permission: "business_partner_can_upload", prefix: "partner-offers", event: "business_partner_image_uploaded" });
}

/**
 * POST /api/biz/market/image?org=… (multipart, field "file") — a photo for a product of the
 * organization; business_market_save_listing accepts only market-listings/<org>/… for it.
 */
function handleMarketImage(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  return storeMeasuredImage(request, url, env, deps, { permission: "business_market_can_upload", prefix: "market-listings", event: "business_market_image_uploaded" });
}

/**
 * POST /api/biz/org/image?org=… (multipart, field "file") — the organization's logo or cover, shown on
 * its page on HIMMIH; business_set_org_branding accepts only org-branding/<org>/… for them.
 */
function handleOrgImage(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  return storeMeasuredImage(request, url, env, deps, { permission: "business_org_can_brand", prefix: "org-branding", event: "business_org_image_uploaded" });
}

/**
 * POST /api/biz/panfilo/media?org=…&account=… (multipart, field "file") — a creative image for a
 * linked Ads account, from a Panfilo.ai card. Same imageProfile + Ads inspectAdImage chain as
 * /api/ads/creatives/upload; registered with ads_register_media_asset (service role) for this member.
 */
function handlePanfiloCreativeMedia(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  return storeMeasuredImage(request, url, env, deps, {
    permission: "business_ads_can_upload_creative",
    prefix: "ads",
    event: "business_panfilo_creative_media_uploaded",
    adsCreative: true,
  });
}

/**
 * Stores one picture for an organization. Same-origin + session + CSRF like every write; the database
 * decides whether the caller may (route.permission). What is stored is decided by what the file
 * MEASURES (worker/imageProfile.ts, as the social upload route does): a readable image inside the
 * standard profile is kept as sent, one outside it is re-encoded here through the IMAGES binding, and
 * anything else — unreadable, a decompression bomb, a file that cannot be re-encoded, an animation —
 * is refused; the oversized original is never a fallback. Ads creatives then pass inspectAdImage and
 * register through ads_register_media_asset — still one MEDIA.put.
 */
async function storeMeasuredImage(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps, route: MeasuredImageRoute): Promise<Response> {
  const { session, setCookie } = await requireSessionWrite(request, url, env, deps);
  await rateLimit(deps, session.uid, "upload");
  const org = url.searchParams.get("org") || "";
  const accountId = url.searchParams.get("account") || "";
  if (!UUID_RE.test(org)) throw new BusinessHttpError(400, "Invalid request.");
  if (route.adsCreative && !UUID_RE.test(accountId)) throw new BusinessHttpError(400, "Invalid request.");
  const maxBytes = route.adsCreative ? AD_IMAGE_MAX_BYTES : IMAGE_HARD_LIMITS.MAX_INPUT_BYTES;
  const declared = Number(request.headers.get("Content-Length") || "0");
  if (!declared || declared > maxBytes + 64 * 1024) throw new BusinessHttpError(413, "Request too large.");
  const type = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (type !== "multipart/form-data") throw new BusinessHttpError(415, "Invalid request.");
  if (!env.MEDIA) throw new BusinessHttpError(503, "HIMMIH Business is not configured yet.");

  const allowed = await userRpc(
    env,
    session.at,
    route.permission,
    route.adsCreative ? { p_org_id: org, p_account_id: accountId } : { p_org_id: org },
  );
  if (!allowed.ok) {
    const mapped = mapBusinessRpcError(allowed.status, allowed.data);
    throw new BusinessHttpError(mapped.status, mapped.error);
  }

  const file = await readUploadedFile(request, deps, maxBytes + 64 * 1024);
  if (!(file instanceof File) || file.size === 0 || file.size > maxBytes) {
    throw new BusinessHttpError(413, route.adsCreative ? "Images must be 5 MB or smaller." : MEASURED_IMAGE_MESSAGE);
  }
  if (!(await deps.allowRateLimit(session.uid, "business-upload-bytes", 86400, MEASURED_UPLOAD_DAILY_BYTES, file.size))) {
    throw new BusinessHttpError(429, "Too many requests. Please wait a moment and try again.");
  }
  const profile = IMAGE_PROFILES.standard;
  let bytes = new Uint8Array(await file.arrayBuffer());
  let measured = measureImage(bytes);
  // A product photo, an offer image, a logo and a cover are still pictures: an animation is refused before any decoder sees it.
  if (measured?.format === "gif") throw new BusinessHttpError(415, MEASURED_IMAGE_MESSAGE);
  const verdict = judgeImage(measured, bytes.byteLength, profile);
  if (verdict.action === "reject") throw new BusinessHttpError(415, MEASURED_IMAGE_MESSAGE);
  if (verdict.action === "normalize") {
    const normalized = await normalizeImage(env.IMAGES, bytes, profile);
    if (!normalized) throw new BusinessHttpError(415, "This image could not be optimized. Send a smaller JPEG or PNG.");
    bytes = normalized;
    measured = measureImage(bytes);
  }
  let stored = measured ? storedImageType(measured.format) : null;
  if (!stored) throw new BusinessHttpError(415, MEASURED_IMAGE_MESSAGE);

  let width: number | null = measured?.width ?? null;
  let height: number | null = measured?.height ?? null;
  if (route.adsCreative) {
    // Ads rules on exactly what will be stored (same as /api/ads/creatives/upload).
    try {
      const image = inspectAdImage(bytes);
      bytes = image.bytes;
      stored = { extension: image.extension, contentType: image.type };
      width = image.width;
      height = image.height;
    } catch (error) {
      throw new BusinessHttpError(415, error instanceof AdImageError ? error.message : "The image could not be read.");
    }
  }

  const key = route.adsCreative
    ? `ads/${accountId.toLowerCase()}/${crypto.randomUUID()}.${stored.extension}`
    : `${route.prefix}/${org.toLowerCase()}/${crypto.randomUUID()}.${stored.extension}`;
  await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: stored.contentType } });

  if (route.adsCreative) {
    const registered = await businessServiceRpc(env, "ads_register_media_asset", {
      p_account_id: accountId,
      p_user_id: session.uid,
      p_media_key: key,
      p_media_type: stored.contentType,
      p_width: width,
      p_height: height,
      p_byte_size: bytes.byteLength,
      p_sha256: await sha256Hex(bytes),
    });
    if (!registered.ok || !registered.data?.id) {
      await env.MEDIA.delete(key).catch(() => undefined);
      const mapped = mapBusinessRpcError(registered.status, registered.data);
      throw new BusinessHttpError(mapped.status, mapped.error);
    }
    logEvent(route.event, { user: session.uid, org, account: accountId, normalized: verdict.action === "normalize" });
    return jsonResponse(deps, {
      data: { id: registered.data.id, media_key: key, width, height },
    }, 200, setCookie ? { "Set-Cookie": setCookie } : {});
  }

  logEvent(route.event, { user: session.uid, org, format: measured?.format, normalized: verdict.action === "normalize" });
  return jsonResponse(deps, { data: { url: `/media/${key}` } }, 200, setCookie ? { "Set-Cookie": setCookie } : {});
}

// ── Card payments (plans, Panfilo.ai credits) ─────────────────────────────────────────────
// The database decides who may pay, for which organization and how much (payment_begin_business_checkout); this file
// only authenticates the member, spends the budgets and turns the outcome into a response.

/** Per client address, beside the per-member `card` budget: a card checkout costs a provider call. */
const CARD_IP_LIMIT: readonly [number, number] = [20, 3600];
const PAYMENT_BODY_MAX_BYTES = 1024;

/** The Business sentences for a refusal of the payments module. Every one is in the translated catalogue (src/business/i18n/serverErrors.ts). */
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
      return status === 503 ? "Card payments are not configured yet." : "Card payment is not available for this organization.";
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
  deps: BusinessDeps,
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

/** The member the payments module acts for: the id the session was opened for and the token they hold. */
function paymentPrincipal(session: BusinessSession): CheckoutPrincipal {
  return { userId: session.uid, accessToken: session.at };
}

/** A money route re-checks the account with the identity provider; the cached lookup of a read is not enough to spend on. */
async function requireFreshSession(deps: BusinessDeps, session: BusinessSession): Promise<void> {
  if ((await deps.payments.getUserIdFresh(session.at)) !== session.uid) throw new BusinessHttpError(401, "Your session has expired. Sign in again.", true);
}

async function readPaymentBody(request: Request, deps: BusinessDeps): Promise<Record<string, unknown>> {
  const body = await readSmallJson<unknown>(request, deps, PAYMENT_BODY_MAX_BYTES);
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new BusinessHttpError(400, "Invalid request.");
  return Object.fromEntries(Object.entries(body));
}

/** POST /api/biz/billing/card {org_id, purpose, code}: the hosted page's address for a plan or a credits pack. */
async function handleCardStart(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  requireJson(request);
  const { session, setCookie } = await requireSessionWrite(request, url, env, deps);
  await requireFreshSession(deps, session);
  await rateLimit(deps, session.uid, "card");
  const [ipMax, ipWindow] = CARD_IP_LIMIT;
  if (!(await deps.allowRateLimit(deps.payments.clientIp(request), "business-card-ip", ipWindow, ipMax))) {
    throw new BusinessHttpError(429, "Too many requests. Please wait a moment and try again.");
  }

  const body = await readPaymentBody(request, deps);
  const organizationId = body.org_id;
  const purpose = body.purpose;
  const code = body.code;
  if (typeof organizationId !== "string" || !UUID_RE.test(organizationId) || !isBusinessPaymentPurpose(purpose) || !isBusinessItemCode(code)) {
    throw new BusinessHttpError(400, "Invalid request.");
  }

  const extra: Record<string, string> = setCookie ? { "Set-Cookie": setCookie } : {};
  const outcome = await startBusinessCardCheckout(env, deps.payments, paymentPrincipal(session), { purpose, organizationId, code });
  if (!outcome.ok) return paymentFailure(deps, outcome, "The payment could not be started. Try again.", extra);
  return jsonResponse(deps, { data: outcome.value }, 200, extra);
}

/** GET /api/biz/billing/methods?org_id=&purpose=: whether the card is open for each plan or pack of the organization. */
async function handleCardMethods(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  const resolved = await resolveBusinessSession(request, env, deps);
  if (!resolved) throw new BusinessHttpError(401, "Your session has expired. Sign in again.", true);
  await rateLimit(deps, resolved.session.uid, "read");
  const organizationId = url.searchParams.get("org_id");
  const purpose = url.searchParams.get("purpose");
  if (organizationId === null || !UUID_RE.test(organizationId) || !isBusinessPaymentPurpose(purpose)) throw new BusinessHttpError(400, "Invalid request.");

  const extra: Record<string, string> = resolved.setCookie ? { "Set-Cookie": resolved.setCookie } : {};
  const outcome = await businessCardMethods(env, paymentPrincipal(resolved.session), { purpose, organizationId });
  if (!outcome.ok) return paymentFailure(deps, outcome, "The request could not be completed. Try again.", extra);
  return jsonResponse(deps, { data: outcome.value }, 200, extra);
}

/** POST /api/biz/billing/confirm {checkout_id}: the member's return from the hosted page, answered from our own state. */
async function handleCardConfirm(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response> {
  requireJson(request);
  const { session, setCookie } = await requireSessionWrite(request, url, env, deps);
  await requireFreshSession(deps, session);
  await rateLimit(deps, session.uid, "card_confirm");

  const body = await readPaymentBody(request, deps);
  const checkoutId = body.checkout_id;
  if (typeof checkoutId !== "string" || !UUID_RE.test(checkoutId)) throw new BusinessHttpError(400, "Invalid request.");

  const extra: Record<string, string> = setCookie ? { "Set-Cookie": setCookie } : {};
  const outcome = await confirmBusinessCheckout(env, deps.payments, paymentPrincipal(session), checkoutId);
  if (!outcome.ok) return paymentFailure(deps, outcome, "The request could not be completed. Try again.", extra);
  return jsonResponse(deps, { data: outcome.value }, 200, extra);
}

// ── Router ───────────────────────────────────────────────────────────────────────────────

/** On the Business host, which backend paths may be served at all. */
export function businessHostAllowsPath(pathname: string, method: string): boolean {
  if (pathname.startsWith("/api/biz/")) return true;
  if (method === "GET" && (pathname.startsWith("/api/public/") || pathname.startsWith("/media/"))) return true;
  return false;
}

/**
 * Entry point from worker/index.ts. Returns a Response for every request it owns and null for
 * requests the existing router should handle. Host isolation first:
 *   - on business.immitrip.com only /api/biz/*, public GET data and /media/* reach the backend;
 *   - on the social hosts /api/biz/* is limited to the SSO start route;
 *   - on the Ads host the Ads gateway (which runs before this) already refuses /api/biz/*.
 */
export async function handleBusinessRequest(request: Request, url: URL, env: BusinessEnv, deps: BusinessDeps): Promise<Response | null> {
  const { pathname } = url;
  const surface = surfaceForUrl(url);
  const isBackendPath = pathname.startsWith("/api/") || pathname.startsWith("/private/")
    || pathname.startsWith("/media/") || pathname.startsWith("/shorts-media/") || pathname.startsWith("/story-media/");

  if (surface === "business" && isBackendPath && !businessHostAllowsPath(pathname, request.method)) {
    return jsonResponse(deps, { error: "Not found." }, 404);
  }
  if (!pathname.startsWith("/api/biz/")) return null;

  try {
    if (surface !== "business") {
      if (surface === "social" && pathname === "/api/biz/sso/start" && request.method === "POST") return await handleSsoStart(request, url, env, deps);
      return jsonResponse(deps, { error: "Not found." }, 404);
    }
    if (pathname === "/api/biz/session" && request.method === "GET") return await handleSessionRead(request, env, deps);
    if (pathname === "/api/biz/sso/exchange" && request.method === "POST") return await handleSsoExchange(request, url, env, deps);
    if (pathname === "/api/biz/session/logout" && request.method === "POST") return await handleLogout(request, url, env, deps);
    if (pathname === "/api/biz/talent/cv" && request.method === "GET") return await handleTalentCv(request, url, env, deps);
    if (pathname === "/api/biz/partners/image" && request.method === "POST") return await handlePartnerImage(request, url, env, deps);
    if (pathname === "/api/biz/market/image" && request.method === "POST") return await handleMarketImage(request, url, env, deps);
    if (pathname === "/api/biz/org/image" && request.method === "POST") return await handleOrgImage(request, url, env, deps);
    if (pathname === "/api/biz/panfilo/desk" && request.method === "POST") return await handlePanfiloDesk(request, url, env, deps);
    if (pathname === "/api/biz/panfilo/stream" && request.method === "GET") return await handlePanfiloStream(request, url, env, deps);
    if (pathname === "/api/biz/panfilo/turn" && request.method === "POST") return await handlePanfiloTurn(request, url, env, deps);
    if (pathname === "/api/biz/panfilo/conversation" && request.method === "POST") return await handlePanfiloConversation(request, url, env, deps);
    if (pathname === "/api/biz/panfilo/reset" && request.method === "POST") return await handlePanfiloReset(request, url, env, deps);
    if (pathname === "/api/biz/panfilo/tool" && request.method === "POST") return await handlePanfiloTool(request, url, env, deps);
    if (pathname === "/api/biz/panfilo/media" && request.method === "POST") return await handlePanfiloCreativeMedia(request, url, env, deps);
    if (pathname === "/api/biz/billing/card" && request.method === "POST") return await handleCardStart(request, url, env, deps);
    if (pathname === "/api/biz/billing/methods" && request.method === "GET") return await handleCardMethods(request, url, env, deps);
    if (pathname === "/api/biz/billing/confirm" && request.method === "POST") return await handleCardConfirm(request, url, env, deps);
    if (pathname === "/api/biz/transfer-evidence" && request.method === "POST") return await handleEvidenceRecord(request, url, env, deps);
    if (pathname === "/api/biz/transfer-evidence/photo" && request.method === "GET") return await handleEvidencePhoto(request, url, env, deps);
    if (pathname === "/api/biz/transfer-evidence/photo/delete" && request.method === "POST") return await handleEvidenceDelete(request, url, env, deps);
    if (pathname.startsWith("/api/biz/rpc/") && request.method === "POST") {
      return await handleRpc(pathname.slice("/api/biz/rpc/".length), request, url, env, deps);
    }
    return jsonResponse(deps, { error: "Not found." }, 404);
  } catch (error) {
    if (error instanceof BusinessHttpError) {
      return jsonResponse(deps, { error: error.message }, error.status, error.clearCookie ? { "Set-Cookie": codec.clearCookie() } : {});
    }
    logEvent("business_unhandled_error", { path: pathname, error: (error as Error)?.name });
    return jsonResponse(deps, { error: "Server error." }, 500);
  }
}
