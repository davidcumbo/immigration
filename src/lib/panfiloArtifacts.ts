/**
 * Panfilo artefact client — Fase 2, items 1 + 5.
 *
 * Calls the Worker (`/api/ai/artifacts`), which proxies to the AI runtime
 * (`POST /v1/ai/artifacts`). The Worker proxy route is January work — see
 * docs/fase2-capacidades-muse.md — until then these calls 404 and the
 * caller must surface that, not pretend an artefact exists.
 *
 * `audience` selects the surface: "trip" (Social) or "business"
 * (HIMMIH BUSINESS, business.immitrip.com).
 */
import { platformUrl } from "./platform";
export type ArtifactFormat = "pdf" | "docx";
export type ArtifactAudience = "trip" | "business";
export type ArtifactTemplateId =
  | "motivation_letter"
  | "europass_cv"
  | "document_checklist"
  | "case_summary"
  | "sponsored_campaign_report"
  | "leads_summary"
  | "legal_work_case_sheet";

export interface ArtifactRequestInput {
  template: ArtifactTemplateId;
  format?: ArtifactFormat;
  audience?: ArtifactAudience;
  title: string;
  data: Record<string, unknown>;
  tenant_id: string;
  case_id?: string | null;
  campaign_id?: string | null;
  language?: string;
}

export interface ArtifactResponse {
  artifact_id: string;
  template: ArtifactTemplateId;
  format: ArtifactFormat;
  audience: ArtifactAudience;
  title: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  download_url: string;
  review_passed: boolean;
  review_notes: string[];
  markdown: string;
}

export interface ArtifactTemplateInfo {
  id: ArtifactTemplateId;
  label: string;
  audience: ArtifactAudience;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(platformUrl(path), {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    throw new Error(`artefact request failed: ${res.status}`);
  }
  return (await res.json()) as T;
}

export async function listArtifactTemplates(): Promise<ArtifactTemplateInfo[]> {
  const data = await requestJson<{ templates: ArtifactTemplateInfo[] }>("/api/ai/artifacts/templates");
  return data.templates;
}

export async function createArtifact(input: ArtifactRequestInput): Promise<ArtifactResponse> {
  return requestJson<ArtifactResponse>("/api/ai/artifacts", {
    method: "POST",
    body: JSON.stringify({
      format: "pdf",
      audience: "trip",
      language: "pt",
      ...input,
    }),
  });
}
