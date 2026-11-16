import { normalizeUserText } from "../../src/lib/textSecurity";
import { formatBrainInstructions, selectBrainInstructions } from "../../src/lib/panfiloBrain";
import { formatPromptToday } from "../../src/lib/panfiloText";
import {
  DOCUMENT_REVIEW_PROMPT_VERSION,
  buildDocumentReviewPrompt,
  parseDocumentReview,
  type DocumentReview,
} from "../../src/lib/panfiloDocumentReview";
import { AI_SERVER_SAFETY_RULES } from "./safety";
import { AI_FEATURE, type BeginTurnInput, type BeginTurnResult, type ReleaseTurnResult, type SettleTurnInput, type SettleTurnResult, type TurnLimit } from "./usage";

/**
 * POST /api/ai/document-review — the Documents tab's AI analysis, done by the server.
 *
 * Before: the browser downloaded the file, sent it to the model with its own prompt and wrote
 * the verdict (status, is_completed) into journey_documents itself, so anyone could write
 * "approved". Now the browser names a document; the server reads that document AS THE USER,
 * reads its file from private storage by the stored key (which must sit under the user's own
 * prefix), asks the model, and records the verdict through journey_record_ai_review with an HMAC
 * signature — the only path that can set ai_verified. Money is reserved before and settled from
 * the provider's token counts after, like every v2 call.
 */

export const REVIEW_MAX_FILE_BYTES = 8 * 1024 * 1024;
export const REVIEW_MAX_OUTPUT_TOKENS = 4096;
/** What an image or a short PDF adds to the prompt for the reservation (settled from real usage). */
const REVIEW_FILE_TOKEN_ALLOWANCE = 4000;
const RESERVE_CHARS_PER_TOKEN = 3;

const MESSAGES = Object.freeze({
  unavailable: "A análise de documentos está temporariamente indisponível.",
  notFound: "Documento não encontrado.",
  noFile: "Este documento ainda não tem ficheiro. Faz o upload antes de pedir a análise.",
  tooLarge: "O ficheiro é demasiado grande para análise (máximo 8 MB). Envia uma foto mais leve ou um PDF mais pequeno.",
  unsupported: "Este tipo de ficheiro não pode ser analisado. Envia uma foto (JPG, PNG, WEBP, HEIC) ou um PDF.",
  invalidAnswer: "A análise não devolveu um resultado válido. Tenta novamente.",
  fileChanged: "O ficheiro foi substituído durante a análise. Pede a análise outra vez.",
  session: "Sessão inválida ou expirada.",
});

export interface ReviewDocumentRow {
  id: string;
  title: string;
  storage_key: string | null;
}

export interface ReviewContext {
  userName: string | null;
  profile: { origin_country?: unknown; destination_country?: unknown; visa_type?: unknown } | null;
  brain: Array<{ id: string; title: string; category: string; content: string; created_at?: string | null }>;
}

export interface VisionCall {
  ok: boolean;
  status: number;
  text: string;
  usage: { inputTokens: number; outputTokens: number } | null;
  /** The model that wrote `text`. Absent means the reserved model. */
  modelId?: string;
}

export interface ReviewDeps {
  userId: string;
  loadDocument: (documentId: string) => Promise<ReviewDocumentRow | null | "error">;
  loadContext: () => Promise<ReviewContext | null>;
  readFile: (key: string) => Promise<Uint8Array | null | "too_large">;
  logBrainUsage: (brain: ReviewContext["brain"]) => Promise<void>;
  usage: {
    begin: (input: BeginTurnInput) => Promise<BeginTurnResult>;
    settle: (input: SettleTurnInput) => Promise<SettleTurnResult>;
    release: (reservationId: string, reason: string) => Promise<ReleaseTurnResult>;
  };
  modelId: string;
  callVision: (body: unknown) => Promise<VisionCall>;
  signingKey: string;
  record: (args: { documentId: string; storageKey: string; issuedAtMs: number; review: string; signature: string }) =>
    Promise<{ ok: boolean; status: number; code: string | null }>;
  limitResponse: (limit: TurnLimit) => Response;
  error: (status: number, message: string) => Response;
  json: (data: unknown) => Response;
  complianceMessage: string;
  fallbackUserName: (language: string) => string;
  now: () => number;
}

export interface ReviewInput {
  documentId: string;
  language: string;
}

/** The file type from its first bytes — never from the name or a browser-supplied MIME. */
export function sniffReviewMimeType(bytes: Uint8Array): string | null {
  const starts = (sig: number[], offset = 0) => sig.every((b, i) => bytes[offset + i] === b);
  if (starts([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  if (starts([0x25, 0x50, 0x44, 0x46])) return "application/pdf";
  const brand = new TextDecoder().decode(bytes.slice(4, 12));
  if (brand.startsWith("ftyp") && /heic|heix|mif1|msf1/.test(brand)) return "image/heic";
  return null;
}

export async function sha256Hex(bytes: Uint8Array | string): Promise<string> {
  const data = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The signature journey_record_ai_review() recomputes, over exactly these bytes. */
export async function signReview(
  key: string,
  parts: { documentId: string; userId: string; storageKey: string; issuedAtMs: number; review: string },
): Promise<string> {
  const message = ["journey-ai-review-v1", parts.documentId.toLowerCase(), parts.userId.toLowerCase(), parts.storageKey, String(parts.issuedAtMs), parts.review].join("|");
  const cryptoKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(message));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Base64 a block at a time — blocks of a multiple of 3 bytes, so the pieces join without padding —
 * so an 8 MB file never becomes one 8 MB binary string on its way to base64 (an isolate serving a
 * few reviews at once must not run out of memory: that would end every other request it holds).
 */
export function toBase64(bytes: Uint8Array): string {
  const piece = 0x8000;
  const block = piece * 3;
  const encoded: string[] = [];
  for (let start = 0; start < bytes.length; start += block) {
    const end = Math.min(start + block, bytes.length);
    let binary = "";
    for (let i = start; i < end; i += piece) binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + piece, end)));
    encoded.push(btoa(binary));
  }
  return encoded.join("");
}

function reservationError(result: Exclude<BeginTurnResult, { ok: true }>, deps: ReviewDeps): Response {
  switch (result.kind) {
    case "limit":
      return deps.limitResponse(result.limit);
    case "compliance":
      return deps.error(423, deps.complianceMessage);
    case "auth":
      return deps.error(401, MESSAGES.session);
    default:
      console.error(JSON.stringify({ event: "ai_review_reservation_refused", kind: result.kind }));
      return deps.error(503, MESSAGES.unavailable);
  }
}

export async function runDocumentReview(input: ReviewInput, deps: ReviewDeps): Promise<Response> {
  const [document, context] = await Promise.all([deps.loadDocument(input.documentId), deps.loadContext()]);
  if (document === "error" || !context) return deps.error(503, MESSAGES.unavailable);
  if (!document) return deps.error(404, MESSAGES.notFound);
  const storageKey = document.storage_key;
  if (!storageKey) return deps.error(409, MESSAGES.noFile);
  // RLS already scoped the row to the user; the prefix check keeps the key honest too.
  if (!storageKey.startsWith(`private/journey/${deps.userId}/`)) {
    console.error(JSON.stringify({ event: "ai_review_foreign_key" }));
    return deps.error(404, MESSAGES.notFound);
  }

  const file = await deps.readFile(storageKey);
  if (file === "too_large") return deps.error(413, MESSAGES.tooLarge);
  if (!file) return deps.error(409, MESSAGES.noFile);
  const mimeType = sniffReviewMimeType(file);
  if (!mimeType) return deps.error(415, MESSAGES.unsupported);
  const fileSha256 = await sha256Hex(file);

  const brainSelection = selectBrainInstructions(context.brain);
  if (brainSelection.omitted.length > 0) {
    console.warn(JSON.stringify({ event: "ai_brain_over_budget", assistant: "document_review", omitted: brainSelection.omitted.length }));
  }
  const brain = brainSelection.included;
  const prompt = buildDocumentReviewPrompt({
    language: input.language,
    brainInstructions: formatBrainInstructions(brain),
    userName: context.userName || deps.fallbackUserName(input.language),
    originCountry: context.profile?.origin_country ?? undefined,
    destinationCountry: context.profile?.destination_country ?? undefined,
    visaType: context.profile?.visa_type ?? undefined,
    documentTitle: document.title,
    today: formatPromptToday(input.language, new Date(deps.now())),
  });

  const reservation = await deps.usage.begin({
    feature: AI_FEATURE.vision,
    modelId: deps.modelId,
    estimatedInputTokens: Math.ceil((prompt.length + AI_SERVER_SAFETY_RULES.length) / RESERVE_CHARS_PER_TOKEN) + REVIEW_FILE_TOKEN_ALLOWANCE,
    maxOutputTokens: REVIEW_MAX_OUTPUT_TOKENS,
  });
  if (!reservation.ok) return reservationError(reservation, deps);
  void deps.logBrainUsage(brain).catch(() => {});

  let call: VisionCall;
  try {
    call = await deps.callVision({
      systemInstruction: { parts: [{ text: AI_SERVER_SAFETY_RULES }] },
      contents: [{ role: "user", parts: [{ text: prompt }, { inlineData: { mimeType, data: toBase64(file) } }] }],
      generationConfig: { responseMimeType: "application/json", maxOutputTokens: REVIEW_MAX_OUTPUT_TOKENS },
    });
  } catch {
    call = { ok: false, status: 0, text: "", usage: null };
  }
  if (!call.ok) {
    console.error(JSON.stringify({ event: "ai_review_upstream_unavailable", status: call.status }));
    await deps.usage.release(reservation.reservationId, "O modelo não respondeu");
    return deps.error(502, MESSAGES.unavailable);
  }

  // The member pays only for a verdict they get: an answer that cannot be read, or one that could
  // not be recorded, gives the whole hold back.
  const parsed = parseDocumentReview(call.text);
  if (!parsed) {
    console.warn(JSON.stringify({ event: "ai_review_invalid_answer" }));
    await deps.usage.release(reservation.reservationId, "Resposta do modelo ilegível");
    return deps.error(502, MESSAGES.invalidAnswer);
  }
  // Clean what the database's text rules would refuse (control and bidi characters).
  const review: DocumentReview = {
    status: parsed.status,
    feedback: normalizeUserText(parsed.feedback, 6000).trim() || MESSAGES.invalidAnswer,
    suggestions: parsed.suggestions.map((s) => normalizeUserText(s, 500).trim()).filter(Boolean),
  };
  const modelId = call.modelId || deps.modelId;
  const reviewText = JSON.stringify({ ...review, model_id: modelId, prompt_version: DOCUMENT_REVIEW_PROMPT_VERSION, file_sha256: fileSha256 });
  const issuedAtMs = deps.now();
  const signature = await signReview(deps.signingKey, { documentId: document.id, userId: deps.userId, storageKey, issuedAtMs, review: reviewText });
  // A record that never answered (a timeout, the network: status 0) did not record anything the
  // member can see, so it takes the same way back: the hold is released, never left to expire
  // into a full charge for a verdict nobody received.
  const recorded = await deps.record({ documentId: document.id, storageKey, issuedAtMs, review: reviewText, signature })
    .catch(() => ({ ok: false, status: 0, code: null }));
  if (!recorded.ok) {
    console.error(JSON.stringify({ event: "ai_review_record_failed", status: recorded.status, code: recorded.code }));
    await deps.usage.release(reservation.reservationId, "A análise não foi registada");
    if (recorded.code === "40001") return deps.error(409, MESSAGES.fileChanged);
    return deps.error(503, MESSAGES.unavailable);
  }

  const tokens = call.usage ?? {
    inputTokens: Math.ceil((prompt.length + AI_SERVER_SAFETY_RULES.length) / 4) + 1000,
    outputTokens: Math.ceil(call.text.length / 4),
  };
  const settled = await deps.usage.settle({
    reservationId: reservation.reservationId,
    inputTokens: tokens.inputTokens,
    outputTokens: tokens.outputTokens,
    modelId,
    tokensEstimated: !call.usage,
    promptVersion: DOCUMENT_REVIEW_PROMPT_VERSION,
  });
  const usage = settled.ok ? settled.usage : null;

  return deps.json({
    status: review.status,
    feedback: review.feedback,
    suggestions: review.suggestions,
    aiVerified: review.status === "approved",
    usage,
  });
}
