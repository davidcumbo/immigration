/**
 * Bank-transfer evidence (supabase/migrations/20261106170400_transfer_evidence.sql) — the one module the three gateways
 * share: immitrip.com (/api/transfer-evidence*, Bearer), ads.immitrip.com (/api/ads/transfer-evidence*) and
 * business.immitrip.com (/api/biz/transfer-evidence*), each with its own session, CSRF and rate limits around it.
 *
 *   record   the member's device sent its location and, after a visible 3-2-1 countdown, a selfie. The selfie is an
 *            image like any other upload (AGENTS.md "Media Uploads"): compressed on the device, MEASURED here —
 *            format and pixels read from the bytes, re-encoded through IMAGES when outside the profile, refused when
 *            unreadable or not re-encodable, never stored oversized — then kept privately under
 *            private/transfer-evidence/<member>/<uuid>.<ext>. The row is recorded by service_role with the member
 *            from the verified session (transfer_evidence_record): no browser can record for anyone else, or name a
 *            key nobody uploaded. A record that fails takes its object with it.
 *   stream   a staff member opens a selfie: the database decides with THEIR token (transfer_evidence_photo_key: staff
 *            of the product the reference belongs to) and records the access; this module streams the object it was
 *            told, never cached, never sniffed, sandboxed.
 *   delete   a staff member deletes a selfie: the database marks it deleted and hands back the key (with their token),
 *            the object goes, the key is forgotten.
 *   purge    the cron's retention pass: the selfies of requests resolved 90 days ago and of evidence never used after
 *            24 hours (transfer_evidence_purge_due), deleted from R2, then forgotten.
 */
import {
  IMAGE_HARD_LIMITS, IMAGE_PROFILES, judgeImage, measureImage, normalizeImage, storedImageType, type ImagesBinding,
} from "./imageProfile";
import { TRANSFER_REFERENCE_MAX_LENGTH } from "../src/lib/paymentReferences";

/** The private R2 folder (key: private/<folder>/<member>/<uuid>.<ext>); also purged with the member's account. */
export const TRANSFER_EVIDENCE_FOLDER = "transfer-evidence";
/** A selfie is small (the device sends ~720 px); this bounds the multipart body each gateway reads. */
export const TRANSFER_EVIDENCE_MAX_BYTES = 5 * 1024 * 1024;
export const TRANSFER_EVIDENCE_BODY_MAX_BYTES = TRANSFER_EVIDENCE_MAX_BYTES + 64 * 1024;
const KEY_RE = /^private\/transfer-evidence\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|webp)$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RPC_TIMEOUT_MS = 10_000;
/** Stored types a selfie may be served under (what the measured store writes). */
const SERVED_TYPES = new Set(["image/jpeg", "image/webp"]);

export type TransferEvidencePurpose = "HP" | "HK" | "HT" | "HA" | "HB" | "HC" | "HS";
/** Which purposes each gateway may record: a product records only its own. */
export const TRANSFER_EVIDENCE_PURPOSES = {
  social: ["HP", "HK", "HT", "HS"],
  ads: ["HA"],
  business: ["HB", "HC"],
} as const satisfies Record<string, readonly TransferEvidencePurpose[]>;

export interface TransferEvidenceEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  MEDIA?: R2Bucket;
  IMAGES?: ImagesBinding;
}

/** One answer for a gateway to send as its own JSON: `{ data }` or `{ error, code? }` with a status. */
export interface EvidenceOutcome {
  status: number;
  body: { data?: unknown; error?: string; code?: string };
}

/** A database call made with the CALLER's token (the gateway's own userRpc / callUserRpc). */
export type UserRpc = (fn: string, args: Record<string, unknown>) => Promise<{ ok: boolean; status: number; data: any }>;

const fail = (status: number, error: string, code?: string): EvidenceOutcome => ({ status, body: code ? { error, code } : { error } });

/** The service-role functions this module calls — and nothing else with that key. */
const SERVICE_RPCS = new Set(["transfer_evidence_record", "transfer_evidence_purge_due", "transfer_evidence_forget_keys"]);

async function serviceRpc(env: TransferEvidenceEnv, fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: any }> {
  if (!SERVICE_RPCS.has(fn)) throw new Error(`transfer evidence service rpc not allowed: ${fn}`);
  if (!env.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, status: 503, data: null };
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
  if (!response.ok) console.log(JSON.stringify({ msg: "transfer_evidence_service_rpc_failed", fn, status: response.status, code: data?.code }));
  return { ok: response.ok, status: response.status, data };
}

/** A database refusal as a status: the messages are the migration's own ("transfer evidence: …"), never SQL. */
function refusal(status: number, data: any): EvidenceOutcome {
  const code = typeof data?.code === "string" ? data.code : "";
  if (code === "54000") return fail(429, "Too many requests. Please wait a moment and try again.", "evidence_rate_limited");
  if (code === "42501" || status === 401 || status === 403) return fail(403, "You do not have access to this.", "evidence_forbidden");
  if (code === "P0002") return fail(404, "Not found.", "evidence_not_found");
  if (code === "22023") return fail(400, "Some of the information is not valid.", "evidence_invalid");
  return fail(502, "The request could not be completed. Try again.", "evidence_failed");
}

/** A finite number from a form field, or null when the field is absent or empty; undefined when it is not a number. */
function numberField(form: FormData, name: string): number | null | undefined {
  const raw = form.get(name);
  if (raw === null || raw === "") return null;
  if (typeof raw !== "string" || raw.length > 32) return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

/** An ISO time from a form field (null when absent); undefined when it is not one. */
function timeField(form: FormData, name: string): string | null | undefined {
  const raw = form.get(name);
  if (raw === null || raw === "") return null;
  if (typeof raw !== "string" || raw.length > 40) return undefined;
  const at = Date.parse(raw);
  return Number.isFinite(at) ? new Date(at).toISOString() : undefined;
}

/**
 * Records one member's evidence from the multipart form a gateway read through its bounded reader: `purpose`
 * (the product's reference prefix), optionally `file` (the selfie) with `photo_taken_at`, optionally `latitude`,
 * `longitude`, `accuracy` and `located_at`. The member comes from the gateway's verified session, never the form.
 */
export async function recordTransferEvidence(input: {
  env: TransferEvidenceEnv;
  userId: string;
  form: FormData;
  allowed: readonly TransferEvidencePurpose[];
  /** request.cf.country as the edge saw it (never a request field). */
  networkCountry: string | null;
  userAgent: string | null;
}): Promise<EvidenceOutcome> {
  const { env, userId, form } = input;
  const purpose = form.get("purpose");
  if (typeof purpose !== "string" || !(input.allowed as readonly string[]).includes(purpose)) return fail(400, "Some of the information is not valid.", "evidence_invalid");
  if (!UUID_RE.test(userId)) return fail(403, "You do not have access to this.", "evidence_forbidden");

  const latitude = numberField(form, "latitude");
  const longitude = numberField(form, "longitude");
  const accuracy = numberField(form, "accuracy");
  const locatedAt = timeField(form, "located_at");
  const photoTakenAt = timeField(form, "photo_taken_at");
  if (latitude === undefined || longitude === undefined || accuracy === undefined || locatedAt === undefined || photoTakenAt === undefined
      || (latitude === null) !== (longitude === null)
      || (latitude !== null && (Math.abs(latitude) > 90 || Math.abs(longitude!) > 180))
      || (accuracy !== null && (accuracy < 0 || accuracy > 100_000))) {
    return fail(400, "Some of the information is not valid.", "evidence_invalid");
  }

  const file = form.get("file");
  let key: string | null = null;
  if (file !== null) {
    if (!(file instanceof File) || file.size === 0) return fail(400, "Some of the information is not valid.", "evidence_invalid");
    if (file.size > TRANSFER_EVIDENCE_MAX_BYTES || file.size > IMAGE_HARD_LIMITS.MAX_INPUT_BYTES) return fail(413, "The photo is too large.", "image_too_large");
    if (!env.MEDIA) return fail(503, "The request could not be completed. Try again.", "evidence_unavailable");
    // What is stored is decided by what the bytes MEASURE (worker/imageProfile.ts), never by the declared type.
    const profile = IMAGE_PROFILES.standard;
    let bytes = new Uint8Array(await file.arrayBuffer());
    let measured = measureImage(bytes);
    // A selfie is a still photograph: an animation is refused before any decoder sees it.
    if (measured?.format === "gif") return fail(415, "The photo could not be read.", "image_unreadable");
    const verdict = judgeImage(measured, bytes.byteLength, profile);
    if (verdict.action === "reject") return fail(415, "The photo could not be read.", verdict.reason);
    if (verdict.action === "normalize") {
      const normalized = await normalizeImage(env.IMAGES, bytes, profile);
      if (!normalized) return fail(415, "The photo could not be optimized.", "image_not_optimized");
      bytes = normalized;
      measured = measureImage(bytes);
    }
    const stored = measured ? storedImageType(measured.format) : null;
    if (!stored || !SERVED_TYPES.has(stored.contentType)) return fail(415, "The photo could not be read.", "image_unreadable");
    key = `private/${TRANSFER_EVIDENCE_FOLDER}/${userId.toLowerCase()}/${crypto.randomUUID()}.${stored.extension}`;
    await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: stored.contentType } });
  }
  if (!key && latitude === null) return fail(400, "Some of the information is not valid.", "evidence_invalid");

  const country = input.networkCountry && /^[A-Z]{2}$/.test(input.networkCountry) ? input.networkCountry : null;
  let answered = true;
  const result = await serviceRpc(env, "transfer_evidence_record", {
    p_user_id: userId,
    p_purpose: purpose,
    p_photo_key: key,
    p_photo_taken_at: key ? photoTakenAt : null,
    p_latitude: latitude,
    p_longitude: longitude,
    p_accuracy_m: latitude === null ? null : accuracy,
    p_located_at: latitude === null ? null : locatedAt,
    p_network_country: country,
    p_user_agent: input.userAgent ? input.userAgent.slice(0, 400) : null,
  }).catch(() => {
    answered = false;
    return { ok: false, status: 504, data: null };
  });
  if (!result.ok) {
    // A definite refusal — the database answered with an error (it rolled back), or no call could be made — leaves
    // nothing unrecorded in the bucket. No answer at all (a timeout, a dropped connection, a gateway 5xx with no
    // database error) may hide a record that was written: the object stays, and the line below names it.
    const definite = answered && (result.status < 500 || typeof result.data?.code === "string" || !env.SUPABASE_SERVICE_ROLE_KEY);
    if (key && definite) await env.MEDIA!.delete(key).catch(() => {});
    else if (key) console.log(JSON.stringify({ msg: "transfer_evidence_record_unknown", key, status: result.status }));
    return result.status === 503 && !env.SUPABASE_SERVICE_ROLE_KEY
      ? fail(503, "The request could not be completed. Try again.", "evidence_unavailable")
      : refusal(result.status, result.data);
  }
  console.log(JSON.stringify({ msg: "transfer_evidence_recorded", purpose, photo: Boolean(key), location: latitude !== null }));
  return { status: 200, body: { data: { id: result.data?.id ?? null, has_photo: Boolean(key), has_location: latitude !== null } } };
}

/** The evidence of the references a staff queue shows (the database filters by the caller's product and records it). */
export async function listTransferEvidence(rpc: UserRpc, references: unknown): Promise<EvidenceOutcome> {
  if (!Array.isArray(references) || references.length > 200
      || !references.every((ref) => typeof ref === "string" && ref.length > 0 && ref.length <= TRANSFER_REFERENCE_MAX_LENGTH)) {
    return fail(400, "Some of the information is not valid.", "evidence_invalid");
  }
  if (!references.length) return { status: 200, body: { data: [] } };
  // The staff console lists every product's queue (the owner, 2026-11-07: "os planos do business e ads devem aparecer todos
  // aqui"): HIMMIH TRIP's references go to the platform list, HB-/HC- to Business's and HA- to Ads's — each function is the
  // product's own staff test, so a member of one product's staff never reads another's. A product the caller is not staff of
  // answers nothing (its references simply have no evidence for them), unless nothing at all was readable.
  const own = references.filter((ref) => !/^H[ABC]-/i.test(ref));
  const business = references.filter((ref) => /^H[BC]-/i.test(ref));
  const ads = references.filter((ref) => /^HA-/i.test(ref));
  const [platform, businessResult, adsResult] = await Promise.all([
    own.length ? rpc("transfer_evidence_staff_list", { p_references: own }) : Promise.resolve(null),
    business.length ? rpc("business_admin_transfer_evidence", { p_references: business }) : Promise.resolve(null),
    ads.length ? rpc("ads_admin_transfer_evidence", { p_references: ads }) : Promise.resolve(null),
  ]);
  const parts = [platform, businessResult, adsResult].filter((part): part is NonNullable<typeof part> => part !== null);
  const readable = parts.filter((part) => part.ok);
  if (!readable.length) return refusal(parts[0].status, parts[0].data);
  return { status: 200, body: { data: readable.flatMap((part) => (Array.isArray(part.data) ? part.data : [])) } };
}

/**
 * The staff console's bank-transfer queues of HIMMIH Business (plans, Panfilo.ai credits) and HIMMIH Ads (deposits), each
 * read with the CALLER's token through the product's own staff function — a product they are not staff of answers
 * nothing. The evidence of their references is listTransferEvidence's.
 */
export async function listProductTransfers(rpc: UserRpc): Promise<EvidenceOutcome> {
  const [plans, credits, deposits] = await Promise.all([
    rpc("business_admin_plans", {}),
    rpc("business_admin_panfilo", {}),
    rpc("ads_admin_list_manual_deposits", { p_status: "PENDING", p_limit: 100 }),
  ]);
  if (!plans.ok && !credits.ok && !deposits.ok) return refusal(plans.status, plans.data);
  const pick = (part: { ok: boolean; data: any }, key: string) => (part.ok && Array.isArray(part.data?.[key]) ? part.data[key] : []);
  return {
    status: 200,
    body: {
      data: {
        business_plans: pick(plans, "requests"),
        business_credits: pick(credits, "requests"),
        ads_deposits: pick(deposits, "items"),
      },
    },
  };
}

const DECISIONS = {
  business_plan: "business_admin_review_plan_request",
  business_credit: "business_admin_review_credit_request",
  ads_deposit: "ads_admin_reject_manual_deposit",
} as const;

/**
 * Staff decide a request from the console: approve or refuse a Business plan or credit request, or refuse an Ads deposit
 * (confirming a deposit takes the amount that arrived, which is Ads Manager's own form). The product's function re-checks who
 * may, and what the request's state allows; the note is bounded here and read by the organization.
 */
export async function decideProductTransfer(rpc: UserRpc, input: { kind?: unknown; id?: unknown; approve?: unknown; note?: unknown }): Promise<EvidenceOutcome> {
  const kind = typeof input.kind === "string" && Object.prototype.hasOwnProperty.call(DECISIONS, input.kind) ? (input.kind as keyof typeof DECISIONS) : null;
  const note = input.note === undefined || input.note === null ? null : input.note;
  if (!kind || typeof input.id !== "string" || !UUID_RE.test(input.id) || typeof input.approve !== "boolean"
      || (note !== null && (typeof note !== "string" || note.length > 500))
      || (kind === "ads_deposit" && (input.approve || typeof note !== "string" || !note.trim()))
      || (!input.approve && (typeof note !== "string" || !note.trim()))) {
    return fail(400, "Some of the information is not valid.", "evidence_invalid");
  }
  const cleanNote = typeof note === "string" ? note.trim() || null : null;
  const result = kind === "ads_deposit"
    ? await rpc(DECISIONS[kind], { p_deposit_id: input.id, p_note: cleanNote })
    : await rpc(DECISIONS[kind], { p_request_id: input.id, p_approve: input.approve, p_note: cleanNote });
  if (!result.ok) return refusal(result.status, result.data);
  return { status: 200, body: { data: { ok: true } } };
}

/** The admin's user page: one member's evidence (immitrip.com only; the database decides who may, and records it). */
export async function listMemberTransferEvidence(rpc: UserRpc, userId: unknown): Promise<EvidenceOutcome> {
  if (typeof userId !== "string" || !UUID_RE.test(userId)) return fail(400, "Some of the information is not valid.", "evidence_invalid");
  const result = await rpc("transfer_evidence_for_member", { p_user_id: userId });
  if (!result.ok) return refusal(result.status, result.data);
  return { status: 200, body: { data: Array.isArray(result.data) ? result.data : [] } };
}

/**
 * Streams one selfie to the staff member asking. The database decides with their token and records the access; the
 * object is served as an image of the type it was stored with, never cached, never sniffed, sandboxed.
 */
export async function streamTransferEvidencePhoto(
  env: TransferEvidenceEnv, rpc: UserRpc, evidenceId: string, securityHeaders: Record<string, string>,
): Promise<Response | EvidenceOutcome> {
  if (!UUID_RE.test(evidenceId)) return fail(400, "Some of the information is not valid.", "evidence_invalid");
  if (!env.MEDIA) return fail(503, "The request could not be completed. Try again.", "evidence_unavailable");
  const result = await rpc("transfer_evidence_photo_key", { p_evidence_id: evidenceId });
  if (!result.ok) return refusal(result.status, result.data);
  const key = typeof result.data === "string" ? result.data : "";
  if (!KEY_RE.test(key)) return fail(404, "Not found.", "evidence_not_found");
  const object = await env.MEDIA.get(key);
  const type = object?.httpMetadata?.contentType ?? "";
  if (!object || !SERVED_TYPES.has(type)) return fail(404, "Not found.", "evidence_not_found");
  console.log(JSON.stringify({ msg: "transfer_evidence_photo_streamed", evidence: evidenceId }));
  return new Response(object.body, {
    status: 200,
    headers: {
      ...securityHeaders,
      "Content-Type": type,
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}

/** A staff member deletes one selfie: marked deleted by the database (their token), the object removed, the key forgotten. */
export async function deleteTransferEvidencePhoto(env: TransferEvidenceEnv, rpc: UserRpc, evidenceId: unknown): Promise<EvidenceOutcome> {
  if (typeof evidenceId !== "string" || !UUID_RE.test(evidenceId)) return fail(400, "Some of the information is not valid.", "evidence_invalid");
  if (!env.MEDIA) return fail(503, "The request could not be completed. Try again.", "evidence_unavailable");
  const result = await rpc("transfer_evidence_delete_photo", { p_evidence_id: evidenceId });
  if (!result.ok) return refusal(result.status, result.data);
  const key = typeof result.data === "string" ? result.data : "";
  if (KEY_RE.test(key)) {
    // If either step fails, the retention pass finds the selfie marked deleted with its key still set and finishes it.
    const removed = await env.MEDIA.delete(key).then(() => true, () => false);
    if (removed) await serviceRpc(env, "transfer_evidence_forget_keys", { p_ids: [evidenceId] }).catch(() => undefined);
  }
  console.log(JSON.stringify({ msg: "transfer_evidence_photo_deleted", evidence: evidenceId }));
  return { status: 200, body: { data: { ok: true } } };
}

/**
 * The retention pass (the Worker's cron, once an hour): the selfies whose time is up are deleted from R2 and their keys
 * forgotten. A no-op without the bucket or the service key; bounded per run, idempotent across overlapping runs.
 */
export async function purgeTransferEvidence(env: TransferEvidenceEnv, limit = 100): Promise<{ enabled: boolean; due: number; deleted: number }> {
  if (!env.MEDIA || !env.SUPABASE_SERVICE_ROLE_KEY) return { enabled: false, due: 0, deleted: 0 };
  const due = await serviceRpc(env, "transfer_evidence_purge_due", { p_limit: limit });
  if (!due.ok || !Array.isArray(due.data)) return { enabled: true, due: 0, deleted: 0 };
  const gone: string[] = [];
  for (const item of due.data as Array<{ id?: unknown; key?: unknown }>) {
    if (typeof item?.id !== "string" || !UUID_RE.test(item.id) || typeof item.key !== "string" || !KEY_RE.test(item.key)) continue;
    if (await env.MEDIA.delete(item.key).then(() => true, () => false)) gone.push(item.id);
  }
  if (gone.length) await serviceRpc(env, "transfer_evidence_forget_keys", { p_ids: gone });
  return { enabled: true, due: due.data.length, deleted: gone.length };
}

/** request.cf.country, when the edge set one. */
export function edgeCountry(request: Request): string | null {
  const country = (request as { cf?: { country?: unknown } }).cf?.country;
  return typeof country === "string" && /^[A-Z]{2}$/.test(country) ? country : null;
}
