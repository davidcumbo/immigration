import { supabase } from "./supabase";
import { uploadToR2 } from "./storage";
import { platformUrl } from "./platform";
import { checklistTemplateFor } from "./panfiloChecklistTemplates";

export type PanfiloCase = {
  id: string;
  tenant_id: string;
  case_type: string;
  status: string;
  destination_country: string | null;
  nationality: string | null;
  visa_category: string | null;
  title: string | null;
  updated_at: string;
};

export type PanfiloChecklistItem = {
  id: string;
  code: string;
  label: string;
  status: string;
  due_at: string | null;
  sort_order: number;
};

export type PanfiloApproval = {
  id: string;
  case_id: string;
  tool_name: string;
  summary: string;
  status: string;
  created_at: string;
};

export type PanfiloDocument = {
  id: string;
  case_id: string;
  document_type: string | null;
  r2_key: string;
  sha256: string;
  status: string;
  confidence: string | null;
  created_at: string;
};

async function sha256Hex(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function ensurePersonalCase(input?: {
  caseType?: string;
  destinationCountry?: string;
  nationality?: string;
  visaCategory?: string;
  title?: string;
}): Promise<{ tenant_id: string; case_id: string; case_type: string }> {
  const { data, error } = await supabase.rpc("panfilo_ensure_personal_case", {
    p_case_type: input?.caseType ?? "residence",
    p_destination_country: input?.destinationCountry ?? null,
    p_nationality: input?.nationality ?? null,
    p_visa_category: input?.visaCategory ?? null,
    p_title: input?.title ?? null,
  });
  if (error) throw error;
  const result = data as { tenant_id: string; case_id: string; case_type: string };
  await seedChecklistFromTemplate(
    result.tenant_id,
    result.case_id,
    result.case_type,
    input?.destinationCountry ?? null,
  );
  return result;
}

export async function seedChecklistFromTemplate(
  tenantId: string,
  caseId: string,
  caseType: string,
  destinationCountry?: string | null,
): Promise<void> {
  const { count, error: countError } = await supabase
    .from("panfilo_case_checklist_items")
    .select("id", { count: "exact", head: true })
    .eq("case_id", caseId);
  if (countError) throw countError;
  if ((count ?? 0) > 0) return;

  const rows = checklistTemplateFor(caseType, destinationCountry).map((item) => ({
    tenant_id: tenantId,
    case_id: caseId,
    code: item.code,
    label: item.label,
    sort_order: item.sort_order,
    status: "pending",
  }));
  const { error } = await supabase.from("panfilo_case_checklist_items").upsert(rows, {
    onConflict: "case_id,code",
    ignoreDuplicates: true,
  });
  if (error) throw error;
}

/** Ensures this Business org has a Panfilo business tenant and the member is on it. */
export async function ensureBusinessTenant(
  orgId: string,
): Promise<{ tenant_id: string; organization_id: string; role: string }> {
  const { data, error } = await supabase.rpc("panfilo_ensure_business_tenant", {
    p_org_id: orgId,
  });
  if (error) throw error;
  return data as { tenant_id: string; organization_id: string; role: string };
}

export async function listMyCases(): Promise<PanfiloCase[]> {
  const { data, error } = await supabase
    .from("panfilo_cases")
    .select(
      "id, tenant_id, case_type, status, destination_country, nationality, visa_category, title, updated_at",
    )
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return (data || []) as PanfiloCase[];
}

export async function listChecklist(caseId: string): Promise<PanfiloChecklistItem[]> {
  const { data, error } = await supabase
    .from("panfilo_case_checklist_items")
    .select("id, code, label, status, due_at, sort_order")
    .eq("case_id", caseId)
    .order("sort_order", { ascending: true });
  if (error) throw error;
  return (data || []) as PanfiloChecklistItem[];
}

export async function listCaseDocuments(caseId: string): Promise<PanfiloDocument[]> {
  const { data, error } = await supabase
    .from("panfilo_documents")
    .select("id, case_id, document_type, r2_key, sha256, status, confidence, created_at")
    .eq("case_id", caseId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data || []) as PanfiloDocument[];
}

export async function listPendingDocuments(tenantId?: string): Promise<PanfiloDocument[]> {
  let q = supabase
    .from("panfilo_documents")
    .select("id, case_id, document_type, r2_key, sha256, status, confidence, created_at")
    .in("status", ["uploaded", "processing", "needs_review"])
    .order("created_at", { ascending: true });
  if (tenantId) q = q.eq("tenant_id", tenantId);
  const { data, error } = await q;
  if (error) throw error;
  return (data || []) as PanfiloDocument[];
}

export async function uploadCaseDocument(input: {
  tenantId: string;
  caseId: string;
  file: File;
  documentType?: string;
}): Promise<PanfiloDocument> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("You must be signed in to upload.");

  const sha256 = await sha256Hex(input.file);
  const { key } = await uploadToR2("journey", input.file, {
    private: true,
    filename: input.file.name,
  });

  const { data, error } = await supabase
    .from("panfilo_documents")
    .insert({
      tenant_id: input.tenantId,
      case_id: input.caseId,
      uploaded_by: user.id,
      document_type: input.documentType || null,
      r2_bucket: "immigration-media",
      r2_key: key,
      sha256,
      mime_measured: input.file.type || null,
      status: "needs_review",
      confidence: null,
      extraction: {},
    })
    .select("id, case_id, document_type, r2_key, sha256, status, confidence, created_at")
    .single();
  if (error) throw error;
  const doc = data as PanfiloDocument;

  // Assisted validation: enqueue extract intent (OCR adapter; stub escalates to human review).
  // Failures here must not undo the upload — checklist/docs remain the source of truth.
  try {
    await sendPanfiloCaseMessage({
      caseId: input.caseId,
      tenantId: input.tenantId,
      message: `Extract document ${doc.id}`,
      intent: "extract",
      conversationId: `extract:${doc.id}`,
      documentId: doc.id,
      r2Key: doc.r2_key,
    });
  } catch {
    /* degraded: document stays needs_review for the consultant desk */
  }

  return doc;
}

export async function listPendingApprovals(tenantId?: string): Promise<PanfiloApproval[]> {
  let q = supabase
    .from("panfilo_approvals")
    .select("id, case_id, tool_name, summary, status, created_at")
    .eq("status", "pending")
    .order("created_at", { ascending: true });
  if (tenantId) q = q.eq("tenant_id", tenantId);
  const { data, error } = await q;
  if (error) throw error;
  return (data || []) as PanfiloApproval[];
}

export async function decideApproval(
  approvalId: string,
  decision: "approved" | "rejected",
): Promise<{ approval_id: string; status: string }> {
  const { data, error } = await supabase.rpc("panfilo_decide_approval", {
    p_approval_id: approvalId,
    p_decision: decision,
  });
  if (error) throw error;
  return data as { approval_id: string; status: string };
}

export async function executeApprovedTool(
  approvalId: string,
): Promise<{ approval_id: string; executed: boolean; reason?: string; checklist_code?: string }> {
  const { data, error } = await supabase.rpc("panfilo_execute_approved_tool", {
    p_approval_id: approvalId,
  });
  if (error) throw error;
  return data as {
    approval_id: string;
    executed: boolean;
    reason?: string;
    checklist_code?: string;
  };
}

async function bearerHeaders(json = false): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("You must be signed in.");
  return {
    Authorization: `Bearer ${token}`,
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
}

export type PanfiloCaseMessageResult = {
  status: string;
  eventId?: string;
  conversationId?: string;
  degraded?: boolean;
  hint?: string;
  error?: string;
};

export async function sendPanfiloCaseMessage(input: {
  caseId: string;
  tenantId: string;
  message: string;
  conversationId?: string;
  clientMessageId?: string;
  jurisdiction?: string | null;
  visaCategory?: string | null;
  intent?: "answer" | "extract" | "request_doc";
  documentId?: string;
  r2Key?: string;
}): Promise<PanfiloCaseMessageResult> {
  const headers = await bearerHeaders(true);
  const res = await fetch(platformUrl("/api/panfilo/case/message"), {
    method: "POST",
    headers,
    body: JSON.stringify({
      caseId: input.caseId,
      tenantId: input.tenantId,
      message: input.message,
      conversationId: input.conversationId,
      clientMessageId: input.clientMessageId,
      jurisdiction: input.jurisdiction || undefined,
      visaCategory: input.visaCategory || undefined,
      intent: input.intent || "answer",
      documentId: input.documentId,
      r2Key: input.r2Key,
      agent: "trip_agent",
    }),
  });
  const body = (await res.json().catch(() => ({}))) as PanfiloCaseMessageResult;
  if (!res.ok) {
    throw new Error(body.error || `Message failed (${res.status})`);
  }
  return body;
}

/** Parse Worker SSE with Authorization (EventSource cannot set Bearer headers). */
export async function openPanfiloCaseStream(
  caseId: string,
  onEvent: (type: string, data: unknown) => void,
  signal?: AbortSignal,
): Promise<void> {
  const headers = await bearerHeaders();
  const res = await fetch(
    platformUrl(`/api/panfilo/case/stream?caseId=${encodeURIComponent(caseId)}`),
    {
      method: "GET",
      headers: { ...headers, Accept: "text/event-stream" },
      signal,
    },
  );
  if (!res.ok || !res.body) {
    throw new Error(`Stream failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let eventType = "message";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n");
    buffer = chunks.pop() || "";
    for (const line of chunks) {
      if (line.startsWith("event:")) {
        eventType = line.slice(6).trim() || "message";
        continue;
      }
      if (line.startsWith("data:")) {
        const raw = line.slice(5).trim();
        let data: unknown = raw;
        try {
          data = JSON.parse(raw);
        } catch {
          /* keep string */
        }
        onEvent(eventType, data);
        eventType = "message";
      }
    }
  }
}
