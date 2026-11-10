/**
 * Shared event contracts for Panfilo Trip + Business agents.
 * Edge (Workers), web, and AI Runtime must agree on these shapes.
 * Keep in sync with apps/ai/app/schemas/agent.py QueueEventEnvelope.
 */

export type AgentName = "trip_agent" | "business_agent";

export type AiQueueName =
  | "ai-chat-realtime"
  | "ai-document-processing"
  | "ai-regulatory-refresh"
  | "notifications"
  | "integrations"
  | "dead-letter";

export interface PanfiloQueueEvent {
  event_id: string;
  tenant_id: string;
  case_id: string | null;
  user_id: string;
  idempotency_key: string;
  priority: "low" | "normal" | "high" | "critical";
  retry_count: number;
  created_at: string;
  trace_id?: string;
  span_id?: string;
  agent: AgentName;
  payload: Record<string, unknown>;
}

export interface CitationDTO {
  source_id?: string;
  jurisdiction: string;
  authority?: string;
  title: string;
  version: string;
  effective_from?: string;
  effective_to?: string;
  official_url?: string;
  section_anchor?: string;
  excerpt_hash?: string;
}

export interface AgentAnswerDTO {
  agent: AgentName;
  text: string;
  citations: CitationDTO[];
  confidence: "high" | "medium" | "low" | "unknown";
  jurisdiction?: string;
  requires_human_review: boolean;
  refusal_reason?: string;
  /** Must always be false — UI and validators reject true. */
  visa_approval_claimed: false;
}
