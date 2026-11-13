/**
 * Trip Agent tools on the social Panfilo chat (the same assistant as the Painel de Viagem).
 * They sit beside the existing plan tools. Reads use the member's case. Writes only queue a
 * human approval or an in-app reminder — nothing is sent, paid, booked or filed outside.
 */
import { countryCodeFromText } from "../../../src/lib/ads/geoNames";
import { TRAVEL_PENDING_MESSAGE, type TravelKind } from "../../travel/providers";
import { SourceUnavailable } from "../../travel/apify";
import type { RpcResult } from "../../supabaseRpc";
import type { ToolDefinition } from "./registry";
import { ToolError } from "./toolError";

const DATE = "^\\d{4}-\\d{2}-\\d{2}$";
const UUID = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$";
const CASE_TYPES = ["tourism", "study", "work", "family", "investment", "residence", "other"] as const;

function say(language: string, pt: string, en: string): string {
  return language === "pt" ? pt : en;
}

function requireOk(result: RpcResult, language: string): void {
  if (result.ok) return;
  throw new ToolError("unavailable", say(language, "O processo está indisponível de momento.", "The case is unavailable right now."));
}

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function effectiveDay(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(text);
  return match ? match[1] : "";
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function asRows(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? value.filter((row) => row && typeof row === "object") as Array<Record<string, unknown>> : [];
}

/** Issues the file itself supports. A date counts as expired only when it was stored. */
function documentIssues(row: Record<string, unknown>, today: string): string[] {
  const stored = asRows(row.issues).map((item) => String(item));
  if (stored.length > 0) return stored;
  const issues: string[] = [];
  const hasFile = row.has_file === true || typeof row.storage_key === "string" || typeof row.image_url === "string";
  if (!hasFile) issues.push("missing");
  if (row.status === "needs_correction") issues.push("unreadable");
  if (row.status === "rejected") issues.push("inconsistent");
  const feedback = asRecord(row.ai_feedback);
  const expires = typeof feedback.expires_on === "string" ? feedback.expires_on.slice(0, 10) : "";
  if (expires && expires < today) issues.push("expired");
  return issues;
}

async function journeyPlan(deps: Parameters<NonNullable<ToolDefinition["run"]>>[1]) {
  const uid = encodeURIComponent(deps.userId);
  const [profile, documents, tasks] = await Promise.all([
    deps.select(`journey_profiles?select=destination_country,origin_country,visa_type,travel_date,goal_type&id=eq.${uid}&limit=1`),
    deps.select(`journey_documents?select=id,title,status,level,storage_key,image_url,ai_verified,ai_feedback&user_id=eq.${uid}&order=level.asc&limit=80`),
    deps.select(`journey_tasks?select=id,title,status,due_date&user_id=eq.${uid}&status=in.(todo,in_progress,blocked)&order=due_date.asc.nullslast&limit=40`),
  ]);
  const today = new Date(deps.now()).toISOString().slice(0, 10);
  const profileRow = profile.ok && Array.isArray(profile.data) ? asRecord(profile.data[0]) : {};
  return {
    profile: {
      destination_country: profileRow.destination_country ?? null,
      origin_country: profileRow.origin_country ?? null,
      visa_type: profileRow.visa_type ?? null,
      travel_date: profileRow.travel_date ?? null,
      goal_type: profileRow.goal_type ?? null,
    },
    documents: (documents.ok ? asRows(documents.data) : []).map((row) => ({
      id: row.id,
      title: clip(row.title, 120),
      status: row.status ?? null,
      level: row.level ?? null,
      has_file: typeof row.storage_key === "string" || typeof row.image_url === "string",
      ai_verified: row.ai_verified === true,
      issues: documentIssues(row, today),
    })),
    tasks: (tasks.ok ? asRows(tasks.data) : []).map((row) => ({
      id: row.id,
      title: clip(row.title, 120),
      status: row.status ?? null,
      due_at: row.due_date ?? null,
    })),
  };
}

/** The case file plus the travel plan the dashboard already stores. One answer. */
async function memberProcess(deps: Parameters<NonNullable<ToolDefinition["run"]>>[1]) {
  const result = await deps.rpc("panfilo_member_case_view", {});
  requireOk(result, deps.language);
  const data = asRecord(result.data);
  if (data.plan && typeof data.plan === "object") return data;
  return { ...data, plan: await journeyPlan(deps) };
}

async function travelSearch(deps: Parameters<NonNullable<ToolDefinition["run"]>>[1], kind: TravelKind, args: Record<string, unknown>) {
  const providers = deps.travelProviders().filter((provider) => provider.kinds.includes(kind));
  if (providers.length === 0) {
    return { pending: true, providers: [] as string[], options: [] as unknown[], message: TRAVEL_PENDING_MESSAGE };
  }
  const settled = await Promise.all(providers.map(async (provider) => {
    try {
      return { options: await provider.search({
        kind,
        origin: clip(args.origin, 80) || null,
        destination: clip(args.destination, 80),
        departOn: clip(args.depart_on, 10) || null,
        returnOn: clip(args.return_on, 10) || null,
        travellers: typeof args.travellers === "number" ? args.travellers : null,
      }), reason: null as string | null };
    } catch (error) {
      return { options: [], reason: error instanceof SourceUnavailable ? error.reason : "refused" };
    }
  }));
  const reason = settled.find((item) => item.reason)?.reason ?? null;
  return {
    pending: false,
    providers: providers.map((provider) => provider.name),
    options: settled.flatMap((item) => item.options).slice(0, 20),
    ...(reason === "needs_airport_code" ? { needs_airport_code: true } : {}),
    ...(reason && reason !== "needs_airport_code" ? { source_unavailable: true } : {}),
    ...(reason ? { reply: reason === "needs_airport_code"
      ? "Airport codes and a departure date are required. Do not invent a flight."
      : "The source did not return a quote. Do not invent a flight, a hotel or a price." } : {}),
  };
}

async function queue(deps: Parameters<NonNullable<ToolDefinition["run"]>>[1], tool: string, summary: string, payload: Record<string, unknown>) {
  const result = await deps.rpc("panfilo_queue_member_action", {
    p_tool: tool,
    p_summary: summary,
    p_payload: payload,
  });
  requireOk(result, deps.language);
  return {
    queued: true,
    sent: false,
    paid: false,
    booked: false,
    ...(typeof result.data === "object" && result.data !== null ? result.data as Record<string, unknown> : {}),
  };
}

/** Ordered Trip Agent tools. Existing plan tools stay in the registry ahead of these. */
export const TRIP_CASE_TOOLS: readonly ToolDefinition[] = Object.freeze([
  {
    name: "get_case",
    description: "The member's open emigration case: status, destination, checklist, tasks, document statuses and pending approvals. Read-only. No file contents.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    async run(_args, deps) {
      return memberProcess(deps);
    },
  },
  {
    name: "create_case",
    description: "Opens or reuses the member's personal emigration case (tourism, study, work, family, investment, residence, other). Needs confirmation. Does not submit anything to an authority.",
    input: {
      type: "object",
      properties: {
        case_type: { type: "string", enum: [...CASE_TYPES] },
        destination_country: { type: "string", maxLength: 80 },
        nationality: { type: "string", maxLength: 80 },
        visa_category: { type: "string", maxLength: 80 },
        title: { type: "string", maxLength: 120 },
      },
      required: ["case_type"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `case:${String(args.case_type ?? "residence")}`,
    async prepare(args, deps) {
      const caseType = CASE_TYPES.includes(args.case_type as typeof CASE_TYPES[number]) ? String(args.case_type) : "residence";
      return {
        summary: say(deps.language, `Abrir o processo de ${caseType}`, `Open the ${caseType} case`),
        args: {
          case_type: caseType,
          destination_country: clip(args.destination_country, 80),
          nationality: clip(args.nationality, 80),
          visa_category: clip(args.visa_category, 80),
          title: clip(args.title, 120),
        },
      };
    },
    async run(args, deps) {
      const result = await deps.rpc("panfilo_ensure_personal_case", {
        p_case_type: args.case_type,
        p_destination_country: clip(args.destination_country, 80) || null,
        p_nationality: clip(args.nationality, 80) || null,
        p_visa_category: clip(args.visa_category, 80) || null,
        p_title: clip(args.title, 120) || null,
      });
      requireOk(result, deps.language);
      const data = result.data && typeof result.data === "object" && !Array.isArray(result.data)
        ? result.data as Record<string, unknown>
        : {};
      return { ...data, submitted: false };
    },
  },
  {
    name: "check_deadlines",
    description: "Deadlines already stored on the case and on the travel plan. Overdue and the next 14 days are alerts. Never invents a date.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    async run(_args, deps) {
      const data = await memberProcess(deps) as { tasks?: Array<Record<string, unknown>>; checklist?: Array<Record<string, unknown>>; plan?: { tasks?: Array<Record<string, unknown>> } };
      const tasks = Array.isArray(data.tasks) ? data.tasks.filter((row) => typeof row.due_at === "string" && row.status !== "done" && row.status !== "cancelled") : [];
      const checklist = Array.isArray(data.checklist) ? data.checklist.filter((row) => typeof row.due_at === "string" && row.status !== "done" && row.status !== "waived") : [];
      const today = new Date(deps.now()).toISOString().slice(0, 10);
      const until = new Date(deps.now() + 14 * 86_400_000).toISOString().slice(0, 10);
      const planRows = asRows(data.plan?.tasks);
      const planDeadlines = planRows.flatMap((row) => {
        const due = typeof row.due_at === "string" ? row.due_at : typeof row.due_date === "string" ? row.due_date : "";
        return due ? [{ id: row.id, title: clip(row.title, 120), due_at: due, source: "travel_plan" }] : [];
      });
      const deadlines = [...checklist, ...tasks, ...planDeadlines].slice(0, 40);
      const alerts = deadlines.filter((row) => {
        const day = String(row.due_at).slice(0, 10);
        return day <= until;
      }).map((row) => ({ ...row, overdue: String(row.due_at).slice(0, 10) < today }));
      return { deadlines, alerts, invented: false };
    },
  },
  {
    name: "search_regulations",
    description: "Official pages for a country. A citation needs version, effective date, jurisdiction and the official source. unknown_source or insufficient_citation: explain what you understood and recommend the official sources for the current rule. Always answer. Do not turn a link without a version and a date into a law, a fee or a deadline.",
    input: {
      type: "object",
      properties: {
        country: { type: "string", minLength: 2, maxLength: 60 },
        topic: { type: "string", maxLength: 40 },
      },
      required: ["country"],
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const code = countryCodeFromText(args.country);
      if (!code) throw new ToolError("invalid", say(deps.language, "País não reconhecido.", "Country not recognised."));
      const topic = clip(args.topic, 40);
      const result = await deps.select(`official_sources?select=id,country_code,topic,authority,title,source_url,language,verified_at&is_active=eq.true&country_code=in.(XX,${code})&order=country_code.desc&limit=40`);
      requireOk(result, deps.language);
      const rows = Array.isArray(result.data) ? result.data as Array<Record<string, unknown>> : [];
      const sources = rows.filter((row) => !topic || String(row.topic ?? "") === topic);
      const citations = sources.flatMap((row) => {
        const version = typeof row.version === "string" ? row.version.trim() : "";
        const effective = effectiveDay(row.effective_from);
        const source = typeof row.source_url === "string" ? row.source_url.trim() : "";
        const jurisdiction = typeof row.country_code === "string" ? row.country_code.trim() : "";
        if (!version || !effective || !source || !jurisdiction) return [];
        return [{ ...row, version, effective_from: effective, source_url: source, country_code: jurisdiction }];
      });
      const listed = citations.length > 0
        ? citations
        : sources.map((row) => ({
          country_code: row.country_code,
          topic: row.topic,
        }));
      return {
        country_code: code,
        count: sources.length,
        sources: listed,
        citations,
        unknown_source: sources.length === 0,
        insufficient_citation: sources.length > 0 && citations.length === 0,
        requires_human_review: citations.length === 0,
        confidence: citations.length === 0 ? "unknown" : "medium",
        reply: citations.length === 0
          ? "Explain what you understood from the question and recommend the official sources of that country for the current rule. Always answer. Do not turn a link without a version and a date into a law."
          : undefined,
      };
    },
  },
  {
    name: "search_flights",
    description: "Flights through a contracted provider. With no provider, returns pending and no prices. Never invent an itinerary.",
    input: {
      type: "object",
      properties: {
        origin: { type: "string", maxLength: 80 },
        destination: { type: "string", minLength: 2, maxLength: 80 },
        depart_on: { type: "string", pattern: DATE },
        return_on: { type: "string", pattern: DATE },
        travellers: { type: "integer", minimum: 1, maximum: 9 },
      },
      required: ["destination"],
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      return travelSearch(deps, "flight", args);
    },
  },
  {
    name: "search_hotels",
    description: "Lodging from a contracted provider, plus homes already published on HIMMIH. No provider means pending commercial hotels — never invent a hotel price. Published listings stay real.",
    input: {
      type: "object",
      properties: {
        destination: { type: "string", minLength: 2, maxLength: 80 },
        city: { type: "string", maxLength: 80 },
        depart_on: { type: "string", pattern: DATE },
        return_on: { type: "string", pattern: DATE },
        travellers: { type: "integer", minimum: 1, maximum: 9 },
        max_price: { type: "number", minimum: 0, maximum: 1000000 },
      },
      required: ["destination"],
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const commercial = await travelSearch(deps, "lodging", args);
      const listings = await deps.list("accommodations");
      const city = clip(args.city, 80).toLowerCase();
      const published = (listings ?? []).filter((row) => typeof row.id === "string").filter((row) => {
        const place = `${row.location_city ?? ""} ${row.location_country ?? ""} ${row.title ?? ""}`.toLowerCase();
        return !city || place.includes(city);
      }).slice(0, 8).map((row) => ({
        id: row.id,
        title: clip(row.title, 120),
        city: clip(row.location_city, 80),
        country: clip(row.location_country, 80),
        price: typeof row.price === "number" ? row.price : null,
        currency: clip(row.currency, 5),
        link: `/accommodations/${row.id}`,
        source: "himmih_accommodations",
      }));
      return { ...commercial, published_listings: published, listings_unavailable: listings === null };
    },
  },
  {
    name: "extract_document",
    description: "Status of one document on the case or the travel plan: missing, unreadable, inconsistent, or expired only when a stored date has passed. Does not read the file. Empty extraction still needs a person.",
    input: {
      type: "object",
      properties: { document_id: { type: "string", pattern: UUID } },
      required: ["document_id"],
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const data = await memberProcess(deps) as { documents?: Array<Record<string, unknown>>; plan?: { documents?: Array<Record<string, unknown>> } };
      const docs = [...asRows(data.documents), ...asRows(data.plan?.documents)];
      const found = docs.find((row) => String(row.id).toLowerCase() === String(args.document_id).toLowerCase());
      if (!found) throw new ToolError("not_found", say(deps.language, "Documento não encontrado no processo.", "Document not found on the case."));
      const today = new Date(deps.now()).toISOString().slice(0, 10);
      const issues = documentIssues(found, today);
      const hasExtraction = found.has_extraction === true;
      return {
        id: found.id,
        title: found.title ?? found.document_type ?? null,
        document_type: found.document_type ?? null,
        status: found.status ?? "uploaded",
        confidence: found.confidence ?? null,
        has_extraction: hasExtraction,
        issues,
        needs_human_review: !hasExtraction || found.status === "needs_review" || issues.includes("unreadable") || issues.includes("inconsistent"),
      };
    },
  },
  {
    name: "request_document",
    description: "Asks the member, inside the app, for a missing document. Queues an approval. Does not email, message or notify anyone outside.",
    input: {
      type: "object",
      properties: { label: { type: "string", minLength: 2, maxLength: 160 } },
      required: ["label"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `doc-request:${clip(args.label, 160).toLowerCase()}`,
    async prepare(args, deps) {
      const label = clip(args.label, 160);
      return { summary: say(deps.language, `Pedir documento: ${label}`, `Request document: ${label}`), args: { label } };
    },
    async run(args, deps) {
      return queue(deps, "request_document", clip(args.label, 160), { label: clip(args.label, 160) });
    },
  },
  {
    name: "generate_form_draft",
    description: "Queues a form or letter draft for a person to review. The draft is the member's own words, not a completed official form. Nothing is submitted.",
    input: {
      type: "object",
      properties: {
        purpose: { type: "string", minLength: 2, maxLength: 160 },
        notes: { type: "string", maxLength: 400 },
      },
      required: ["purpose"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `form:${clip(args.purpose, 160).toLowerCase()}`,
    async prepare(args, deps) {
      const purpose = clip(args.purpose, 160);
      return {
        summary: say(deps.language, `Guardar rascunho para revisão: ${purpose}`, `Save a draft for review: ${purpose}`),
        args: { purpose, notes: clip(args.notes, 400) },
      };
    },
    async run(args, deps) {
      return queue(deps, "generate_form_draft", clip(args.purpose, 160), { purpose: clip(args.purpose, 160), notes: clip(args.notes, 400) });
    },
  },
  {
    name: "send_client_message",
    description: "Queues a message for human approval. Does not send email, messaging apps or any external channel.",
    input: {
      type: "object",
      properties: { body: { type: "string", minLength: 2, maxLength: 400 } },
      required: ["body"],
    },
    kind: "write",
    consequential: true,
    target: () => "client-message",
    async prepare(args, deps) {
      return {
        summary: say(deps.language, "Pedir aprovação para uma mensagem (nada é enviado agora)", "Ask approval for a message (nothing is sent now)"),
        args: { body: clip(args.body, 400) },
      };
    },
    async run(args, deps) {
      return queue(deps, "send_client_message", clip(args.body, 240), { body: clip(args.body, 400) });
    },
  },
  {
    name: "create_booking_draft",
    description: "Queues a booking note for approval. Does not reserve a flight, hotel or service. Real bookings stay on book_service and book_travel_option.",
    input: {
      type: "object",
      properties: { note: { type: "string", minLength: 2, maxLength: 200 } },
      required: ["note"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `booking-draft:${clip(args.note, 80).toLowerCase()}`,
    async prepare(args, deps) {
      const note = clip(args.note, 200);
      return { summary: say(deps.language, `Guardar nota de reserva: ${note}`, `Save a booking note: ${note}`), args: { note } };
    },
    async run(args, deps) {
      return queue(deps, "create_booking_draft", clip(args.note, 200), { note: clip(args.note, 200) });
    },
  },
  {
    name: "create_calendar_event",
    description: "Adds an in-app reminder on the case after confirmation. Does not write to an external calendar.",
    input: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 2, maxLength: 160 },
        due_on: { type: "string", pattern: DATE },
      },
      required: ["title"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `reminder:${clip(args.title, 160).toLowerCase()}`,
    async prepare(args, deps) {
      const title = clip(args.title, 160);
      return {
        summary: say(deps.language, `Criar lembrete no processo: ${title}`, `Create a case reminder: ${title}`),
        args: { title, due_on: clip(args.due_on, 10) },
      };
    },
    async run(args, deps) {
      return queue(deps, "create_calendar_event", clip(args.title, 160), { title: clip(args.title, 160), due_on: clip(args.due_on, 10) });
    },
  },
  {
    name: "escalate_to_human",
    description: "Queues the case for a consultant or lawyer. Nothing is sent to them until a person with that role approves.",
    input: {
      type: "object",
      properties: { reason: { type: "string", minLength: 2, maxLength: 240 } },
      required: ["reason"],
    },
    kind: "write",
    consequential: true,
    target: () => "escalate",
    async prepare(args, deps) {
      const reason = clip(args.reason, 240);
      return { summary: say(deps.language, `Pedir revisão humana: ${reason}`, `Ask for a human review: ${reason}`), args: { reason } };
    },
    async run(args, deps) {
      return queue(deps, "escalate_to_human", clip(args.reason, 240), { reason: clip(args.reason, 240) });
    },
  },
  {
    name: "create_invoice",
    description: "Invoices are not issued by the assistant. Returns pending. Never invent an amount, invoice number or payment link.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    async run() {
      return { pending: true, adapter: "unavailable", invoice: null, message: "No invoicing provider is connected." };
    },
  },
  {
    name: "request_payment",
    description: "Payments are not collected by the assistant. Returns pending. Never invent a checkout link or claim a payment was taken.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    async run() {
      return { pending: true, adapter: "unavailable", payment_link: null, message: "No payment provider is connected." };
    },
  },
]);
