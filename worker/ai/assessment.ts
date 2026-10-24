import { countryCodeFromText } from "../../src/lib/ads/geoNames";
import { normalizeUserText } from "../../src/lib/textSecurity";
import type { BrainInstruction } from "../../src/lib/panfiloBrain";
import {
  ASSESSMENT_DISCLAIMER,
  ASSESSMENT_PROMPT_VERSION,
  assessmentProfileSnapshot,
  buildAssessmentPrompt,
  parseAssessment,
  type AssessmentProfile,
  type AssessmentSource,
} from "../../src/lib/panfiloAssessment";
import { formatPromptToday } from "../../src/lib/panfiloText";
import { AI_SERVER_SAFETY_RULES } from "./safety";
import { brainForPrompt } from "./turn";
import type { BeginTurnInput, BeginTurnResult, ReleaseTurnResult, SettleTurnInput, SettleTurnResult, TurnLimit } from "./usage";

/**
 * POST /api/ai/assessment — the AI immigration assessment, done by the server.
 *
 *   1. the member's entitlement (immitrip_entitlements): how many assessments this month;
 *   2. the destination: what the member asked for, or their journey profile's;
 *   3. the official sources for that country (the registry — the only things the model may cite);
 *   4. money reserved, the model asked for JSON, money settled from the provider's counts;
 *   5. the answer validated (src/lib/panfiloAssessment.ts) and recorded through the signed RPC
 *      immigration_assessment_record, which validates the provenance once more and drops any
 *      cost or timeline that cites no real source;
 *   6. what is returned is what the database stored (immigration_assessment_get), never the
 *      model's raw text.
 */

export const ASSESSMENT_MAX_OUTPUT_TOKENS = 4096;
const RESERVE_CHARS_PER_TOKEN = 3;
const SETTLE_CHARS_PER_TOKEN = 4;
const NOTES_MAX_CHARS = 1_000;

const MESSAGES = Object.freeze({
  unavailable: "A avaliação de imigração está temporariamente indisponível.",
  invalidAnswer: "A avaliação não devolveu um resultado válido. Tenta novamente.",
  noDestination: "Indica o país de destino para fazer a avaliação.",
  unknownDestination: "Não reconheci esse país de destino. Escreve o nome do país.",
  quota: "Atingiste o limite de avaliações do teu plano este mês.",
  session: "Sessão inválida ou expirada.",
});

export interface AssessmentInput {
  language: string;
  destination: string | null;
  origin: string | null;
  purpose: string | null;
  notes: string | null;
}

export interface AssessmentModelCall {
  ok: boolean;
  text: string;
  usage: { inputTokens: number; outputTokens: number } | null;
  modelId: string;
}

export interface AssessmentEntitlements {
  features?: { assessments_per_month?: unknown };
  usage?: { assessments_this_month?: unknown };
}

export interface AssessmentDeps {
  userId: string;
  now: () => number;
  loadProfile: () => Promise<AssessmentProfile | null | "error">;
  loadSources: (countryCode: string) => Promise<AssessmentSource[] | null>;
  loadBrain: () => Promise<BrainInstruction[] | null>;
  logBrainUsage: (included: ReadonlyArray<BrainInstruction>) => Promise<void>;
  entitlements: () => Promise<AssessmentEntitlements | null>;
  usage: {
    begin: (input: BeginTurnInput) => Promise<BeginTurnResult>;
    settle: (input: SettleTurnInput) => Promise<SettleTurnResult>;
    release: (reservationId: string, reason: string) => Promise<ReleaseTurnResult>;
  };
  modelId: string;
  callModel: (input: { conversation: Array<{ role: string; content: string }>; maxTokens: number }) => Promise<AssessmentModelCall>;
  signingKey: string;
  record: (input: { issuedAtMs: number; assessment: string; signature: string }) => Promise<{ ok: boolean; status: number; id: string | null; code: string | null }>;
  load: (id: string) => Promise<unknown>;
  limitResponse: (limit: TurnLimit) => Response;
  error: (status: number, message: string, extra?: Record<string, unknown>) => Response;
  json: (data: unknown) => Response;
  complianceMessage: string;
}

/** The signature immigration_assessment_record() recomputes, over exactly these bytes. */
export async function signAssessment(key: string, parts: { userId: string; issuedAtMs: number; assessment: string }): Promise<string> {
  const message = ["immitrip-assessment-v1", parts.userId.toLowerCase(), String(parts.issuedAtMs), parts.assessment].join("|");
  const cryptoKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(message));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function reservationError(result: Exclude<BeginTurnResult, { ok: true }>, deps: AssessmentDeps): Response {
  switch (result.kind) {
    case "limit":
      return deps.limitResponse(result.limit);
    case "compliance":
      return deps.error(423, deps.complianceMessage);
    case "auth":
      return deps.error(401, MESSAGES.session);
    default:
      console.error(JSON.stringify({ event: "ai_assessment_reservation_refused", kind: result.kind }));
      return deps.error(503, MESSAGES.unavailable);
  }
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const clean = normalizeUserText(value, max).trim();
  return clean || null;
}

export async function runAssessment(input: AssessmentInput, deps: AssessmentDeps): Promise<Response> {
  // 1. The entitlement, read on the server; a quota is refused before anything is reserved.
  const entitlements = await deps.entitlements();
  if (!entitlements) return deps.error(503, MESSAGES.unavailable);
  const limit = Number(entitlements.features?.assessments_per_month);
  const used = Number(entitlements.usage?.assessments_this_month);
  if (!Number.isFinite(limit) || !Number.isFinite(used)) return deps.error(503, MESSAGES.unavailable);
  if (used >= limit) return deps.error(403, MESSAGES.quota, { code: "quota", limit, used });

  // 2. The destination and the profile.
  const [profile, allBrain] = await Promise.all([deps.loadProfile(), deps.loadBrain()]);
  if (profile === "error" || !allBrain) return deps.error(503, MESSAGES.unavailable);
  const destination = text(input.destination, 80) ?? text(profile?.destination_country, 80);
  if (!destination) return deps.error(400, MESSAGES.noDestination, { code: "no_destination" });
  const destinationCode = countryCodeFromText(destination);
  if (!destinationCode) return deps.error(400, MESSAGES.unknownDestination, { code: "unknown_destination" });
  const origin = text(input.origin, 80) ?? text(profile?.origin_country, 80) ?? text(profile?.nationality, 80);
  const purpose = text(input.purpose, 80) ?? text(profile?.goal_type, 80) ?? text(profile?.purpose, 80);
  const notes = text(input.notes, NOTES_MAX_CHARS);

  // 3. The sources the model may cite.
  const sources = await deps.loadSources(destinationCode);
  if (sources === null) return deps.error(503, MESSAGES.unavailable);
  const knownSourceIds = new Set(sources.map((source) => source.id.toLowerCase()));

  const brain = brainForPrompt(allBrain, "dashboard");
  const prompt = buildAssessmentPrompt({
    language: input.language,
    destinationCountry: destination,
    destinationCode,
    originCountry: origin,
    purpose,
    notes,
    profile,
    sources,
    brain,
    today: formatPromptToday(input.language, new Date(deps.now())),
  });
  const conversation = [
    { role: "system", content: `${AI_SERVER_SAFETY_RULES}\n\n${prompt}` },
    { role: "user", content: "Faz a avaliação agora, só com o JSON pedido." },
  ];
  const promptChars = conversation.reduce((sum, m) => sum + m.content.length, 0);

  // 4. Money, then the model.
  const reservation = await deps.usage.begin({
    feature: "glm_chat",
    modelId: deps.modelId,
    estimatedInputTokens: Math.ceil(promptChars / RESERVE_CHARS_PER_TOKEN),
    maxOutputTokens: ASSESSMENT_MAX_OUTPUT_TOKENS,
  });
  if (!reservation.ok) return reservationError(reservation, deps);
  void deps.logBrainUsage(brain).catch(() => {});

  let call: AssessmentModelCall;
  try {
    call = await deps.callModel({ conversation, maxTokens: ASSESSMENT_MAX_OUTPUT_TOKENS });
  } catch {
    call = { ok: false, text: "", usage: null, modelId: deps.modelId };
  }
  if (!call.ok) {
    console.error(JSON.stringify({ event: "ai_assessment_upstream_unavailable" }));
    await deps.usage.release(reservation.reservationId, "O modelo não respondeu");
    return deps.error(502, MESSAGES.unavailable);
  }
  const tokens = call.usage ?? {
    inputTokens: Math.ceil(promptChars / SETTLE_CHARS_PER_TOKEN),
    outputTokens: Math.ceil(call.text.length / SETTLE_CHARS_PER_TOKEN),
  };

  // 5. Validate, sign, record — and only then settle: the member pays only for an assessment they
  //    get; an answer that cannot be used, or one that could not be recorded, gives the hold back.
  const parsed = parseAssessment(call.text, knownSourceIds);
  if (!parsed) {
    console.warn(JSON.stringify({ event: "ai_assessment_invalid_answer" }));
    await deps.usage.release(reservation.reservationId, "Resposta do modelo ilegível");
    return deps.error(502, MESSAGES.invalidAnswer, { code: "invalid_answer" });
  }
  const assessment = JSON.stringify({
    origin_country: origin,
    destination_country: destination,
    destination_code: destinationCode,
    purpose,
    summary: parsed.summary,
    profile_snapshot: assessmentProfileSnapshot(profile),
    next_actions: parsed.next_actions,
    missing_information: parsed.missing_information,
    disclaimer: ASSESSMENT_DISCLAIMER[input.language] ?? ASSESSMENT_DISCLAIMER.pt,
    model_id: call.modelId,
    prompt_version: ASSESSMENT_PROMPT_VERSION,
    input_tokens: tokens.inputTokens,
    output_tokens: tokens.outputTokens,
    pathways: parsed.pathways,
  });
  const issuedAtMs = deps.now();
  const signature = await signAssessment(deps.signingKey, { userId: deps.userId, issuedAtMs, assessment });
  // A record that never answered (a timeout, the network: status 0) gives the hold back like a
  // refused one — never left to expire into a full charge for an assessment nobody received.
  const recorded = await deps.record({ issuedAtMs, assessment, signature })
    .catch(() => ({ ok: false, status: 0, id: null, code: null }));
  if (!recorded.ok || !recorded.id) {
    console.error(JSON.stringify({ event: "ai_assessment_record_failed", status: recorded.status, code: recorded.code }));
    await deps.usage.release(reservation.reservationId, "A avaliação não foi registada");
    return deps.error(503, MESSAGES.unavailable);
  }
  const settled = await deps.usage.settle({
    reservationId: reservation.reservationId,
    inputTokens: tokens.inputTokens,
    outputTokens: tokens.outputTokens,
    modelId: call.modelId,
    tokensEstimated: !call.usage,
    promptVersion: ASSESSMENT_PROMPT_VERSION,
  });
  const usage = settled.ok ? settled.usage : null;

  // 6. What the database stored.
  const stored = await deps.load(recorded.id);
  return deps.json({ status: "ok", assessment: stored, missing_information: parsed.missing_information, usage });
}
