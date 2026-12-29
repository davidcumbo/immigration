/**
 * Panfilo queue / session contracts.
 * Keep aligned with packages/panfilo-contracts/events.ts and apps/ai schemas.
 */

export type PanfiloAgentName = "trip_agent" | "business_agent";

export interface PanfiloChatEventV1 {
  version: 1;
  event_id: string;
  tenant_id: string;
  case_id: string;
  user_id: string;
  idempotency_key: string;
  /**
   * ai_begin_turn reservation for this turn (Fase 0, C-2). Set by the edge
   * entry points before the queue send; the consumer settles or releases it.
   * Absent when the turn predates the reservation gate.
   */
  reservation_id?: string;
  priority: "low" | "normal" | "high" | "critical";
  retry_count: number;
  created_at: string;
  trace_id?: string;
  span_id?: string;
  agent: PanfiloAgentName;
  payload: {
    message: string;
    conversation_id: string;
    jurisdiction?: string;
    visa_category?: string;
    intent?:
      | "answer"
      | "extract"
      | "request_doc"
      | "search_regulations"
      | "get_case"
      | "create_case"
      | "extract_document"
      | "validate_document"
      | "request_document"
      | "generate_form_draft"
      | "check_deadlines"
      | "search_flights"
      | "search_hotels"
      | "create_booking_draft"
      | "send_client_message"
      | "create_invoice"
      | "request_payment"
      | "create_calendar_event"
      | "escalate_to_human";
    tool_args?: Record<string, string | number | boolean>;
    /** Journey snapshot taken as the member at enqueue. Never a JWT. */
    member_context?: Record<string, unknown>;
    document_id?: string;
    r2_key?: string;
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function isPanfiloChatEventV1(body: unknown): body is PanfiloChatEventV1 {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  if (b.version !== 1) return false;
  if (typeof b.event_id !== "string" || !UUID_RE.test(b.event_id)) return false;
  if (typeof b.tenant_id !== "string" || !UUID_RE.test(b.tenant_id)) return false;
  if (typeof b.case_id !== "string" || !UUID_RE.test(b.case_id)) return false;
  if (typeof b.user_id !== "string" || !UUID_RE.test(b.user_id)) return false;
  if (typeof b.idempotency_key !== "string" || b.idempotency_key.length < 8) return false;
  if (typeof b.created_at !== "string") return false;
  if (b.agent !== "trip_agent" && b.agent !== "business_agent") return false;
  const payload = b.payload;
  if (!payload || typeof payload !== "object") return false;
  const p = payload as Record<string, unknown>;
  if (typeof p.message !== "string" || p.message.length < 1 || p.message.length > 8000) return false;
  if (typeof p.conversation_id !== "string" || p.conversation_id.length < 1) return false;
  return true;
}
