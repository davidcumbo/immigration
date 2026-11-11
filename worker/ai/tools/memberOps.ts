/**
 * Social Panfilo member-platform actions: apply/save, bookings lifecycle, events, BUY,
 * groups, week/arrival checklists, dependents, attach docs to Modo briefs, travel book gate.
 * Every write is consequential (confirmation card). Runs as the member via their JWT RPCs.
 */
import { PROPOSALS_PATH, RESERVATIONS_PATH, cleanItemText } from "../../../src/lib/panfiloPlatform";
import type { RpcResult } from "../../supabaseRpc";
import { TRAVEL_PENDING_MESSAGE, type TravelKind } from "../../travel/providers";
import type { ToolDefinition } from "./registry";
import { ToolError } from "./toolError";

const ID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const INSTANT = "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?Z$";

function requireOk(result: RpcResult, language: string): void {
  if (result.ok) return;
  const msg = typeof result.data?.message === "string" ? result.data.message : "";
  const code = String(result.data?.code ?? "");
  if (code === "P0002") throw new ToolError("not_found", language === "pt" ? "Não encontrado." : "Not found.");
  if (["22023", "22001", "23514", "22P02"].includes(code)) {
    throw new ToolError("invalid", msg.slice(0, 280) || (language === "pt" ? "Informação inválida." : "Invalid information."));
  }
  throw new ToolError("unavailable", language === "pt" ? "Indisponível de momento." : "Unavailable right now.");
}

function say(language: string, pt: string, en: string): string {
  return language === "pt" ? pt : en;
}

function uuid(value: unknown): string | null {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value.toLowerCase()
    : null;
}

/** Read tools + consequential writes for the priority member ops. */
export const MEMBER_OPS_TOOLS: readonly ToolDefinition[] = Object.freeze([
  {
    name: "get_week_checklist",
    description: "This week's priorities until departure: open tasks due soon, missing/unvalidated docs, visa/stage, travel_date. Read-only synthesis — never invents deadlines. Call before proposing tasks.",
    input: {
      type: "object",
      properties: {
        days: { type: "integer", minimum: 7, maximum: 21, description: "Horizon in days (default 7)." },
      },
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const days = typeof args.days === "number" ? args.days : 7;
      const uid = encodeURIComponent(deps.userId);
      const now = deps.now();
      const until = new Date(now + days * 86_400_000).toISOString().slice(0, 10);
      const today = new Date(now).toISOString().slice(0, 10);
      const [profile, tasks, docs, plan] = await Promise.all([
        deps.select(`journey_profiles?select=destination_country,visa_type,current_stage,planning_stage,travel_date,timeline,purpose&id=eq.${uid}&limit=1`),
        deps.select(`journey_tasks?select=id,title,status,priority,due_date,category,stage&user_id=eq.${uid}&status=in.(todo,in_progress,blocked)&order=due_date.asc.nullslast&limit=40`),
        deps.select(`journey_documents?select=id,title,status,is_completed,ai_verified,level&user_id=eq.${uid}&order=level.asc&limit=80`),
        deps.select(`journey_ai_outputs?select=discovery_completed_at&user_id=eq.${uid}&limit=1`),
      ]);
      const p = (profile.ok && Array.isArray(profile.data) && profile.data[0]) ? profile.data[0] as Record<string, unknown> : {};
      const taskRows = (tasks.ok && Array.isArray(tasks.data) ? tasks.data : []) as Array<Record<string, unknown>>;
      const docRows = (docs.ok && Array.isArray(docs.data) ? docs.data : []) as Array<Record<string, unknown>>;
      const dueSoon = taskRows.filter((t) => {
        const due = typeof t.due_date === "string" ? t.due_date.slice(0, 10) : null;
        return !due || (due >= today && due <= until);
      }).slice(0, 12);
      const overdue = taskRows.filter((t) => typeof t.due_date === "string" && t.due_date.slice(0, 10) < today).slice(0, 8);
      const docsMissing = docRows.filter((d) => d.is_completed !== true && d.status !== "validated").slice(0, 15).map((d) => ({
        id: uuid(d.id),
        title: cleanItemText(d.title, 80),
        status: typeof d.status === "string" ? d.status.slice(0, 30) : null,
        ai_verified: d.ai_verified === true,
        ready_to_validate: d.status === "approved" && d.ai_verified === true,
      }));
      const travelDate = typeof p.travel_date === "string" ? p.travel_date.slice(0, 10) : null;
      const daysToTravel = travelDate ? Math.ceil((Date.parse(`${travelDate}T12:00:00Z`) - now) / 86_400_000) : null;
      return {
        horizon_days: days,
        until,
        destination_country: typeof p.destination_country === "string" ? p.destination_country : null,
        visa_type: typeof p.visa_type === "string" ? p.visa_type : null,
        current_stage: typeof p.current_stage === "string" ? p.current_stage : null,
        travel_date: travelDate,
        days_to_travel: daysToTravel,
        overdue_tasks: overdue.map((t) => ({ id: uuid(t.id), title: cleanItemText(t.title, 100), due_date: t.due_date, priority: t.priority })),
        due_this_week: dueSoon.map((t) => ({ id: uuid(t.id), title: cleanItemText(t.title, 100), due_date: t.due_date, priority: t.priority, status: t.status })),
        documents_open: docsMissing,
        discovery_done: !!(plan.ok && Array.isArray(plan.data) && plan.data[0] && (plan.data[0] as { discovery_completed_at?: unknown }).discovery_completed_at),
        note: "Cross visa × documents × tasks. Propose create_or_update_task / validate_document only when the member asks.",
      };
    },
  },
  {
    name: "get_arrival_checklist",
    description: "Post-arrival logistics checklist (NIF, health, school, groups…). Read-only. Use seed_post_arrival_plan to add the standard 30/90-day steps.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    async run(_args, deps) {
      const result = await deps.rpc("journey_arrival_checklist_list", {});
      requireOk(result, deps.language);
      const steps = Array.isArray(result.data) ? result.data : [];
      return {
        steps: steps.slice(0, 40).map((row: Record<string, unknown>) => ({
          id: uuid(row.id),
          step: cleanItemText(row.step, 160),
          is_completed: row.is_completed === true,
        })),
        completed: steps.filter((row: Record<string, unknown>) => row.is_completed === true).length,
        total: steps.length,
      };
    },
  },
  {
    name: "seed_post_arrival_plan",
    description: "Adds the standard post-arrival 30 or 90-day checklist steps (NIF, health, bank, housing, groups; 90 adds school/renewals/events). Idempotent. Needs confirmation.",
    input: {
      type: "object",
      properties: { horizon: { type: "string", enum: ["30", "90"] } },
      required: ["horizon"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `arrival-seed:${String(args.horizon ?? "90")}`,
    async prepare(args, deps) {
      const h = args.horizon === "30" ? "30" : "90";
      return {
        summary: say(deps.language, `Criar checklist pós-chegada (${h} dias)`, `Create post-arrival checklist (${h} days)`),
        args: { horizon: h },
      };
    },
    async run(args, deps) {
      const result = await deps.rpc("journey_seed_post_arrival_plan", { p_horizon: args.horizon === "30" ? "30" : "90" });
      requireOk(result, deps.language);
      console.log(JSON.stringify({ event: "panfilo_post_arrival_seeded", horizon: args.horizon }));
      return result.data;
    },
  },
  {
    name: "set_arrival_checklist_step",
    description: "Adds or toggles one post-arrival checklist step. Needs confirmation.",
    input: {
      type: "object",
      properties: {
        step: { type: "string", minLength: 2, maxLength: 160 },
        completed: { type: "boolean" },
      },
      required: ["step"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `arrival-step:${String(args.step ?? "").trim().toLowerCase()}`,
    async prepare(args, deps) {
      const step = String(args.step ?? "").trim();
      return {
        summary: say(
          deps.language,
          args.completed === true ? `Marcar feito: ${step}` : `Guardar passo de chegada: ${step}`,
          args.completed === true ? `Mark done: ${step}` : `Save arrival step: ${step}`,
        ),
        args: { step, completed: args.completed === true },
      };
    },
    async run(args, deps) {
      const result = await deps.rpc("journey_arrival_checklist_set", {
        p_step: String(args.step).trim(),
        p_completed: args.completed === true,
      });
      requireOk(result, deps.language);
      return result.data;
    },
  },
  {
    name: "list_dependents",
    description: "Family/dependents on the journey: relationship, label, age_band, school/visa needs. Never DOB or contacts.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    async run(_args, deps) {
      const result = await deps.rpc("journey_dependents_list", {});
      requireOk(result, deps.language);
      const rows = Array.isArray(result.data) ? result.data : [];
      return {
        dependents: rows.slice(0, 12).map((row: Record<string, unknown>) => ({
          id: uuid(row.id),
          relationship: row.relationship,
          label: cleanItemText(row.label, 40),
          age_band: row.age_band,
          needs_school: row.needs_school === true,
          needs_visa: row.needs_visa !== false,
        })),
        count: rows.length,
      };
    },
  },
  {
    name: "save_dependent",
    description: "Adds or updates a dependent (partner/child/parent/other) with age_band only — no date of birth. Needs confirmation.",
    input: {
      type: "object",
      properties: {
        id: { type: "string", pattern: ID },
        relationship: { type: "string", enum: ["partner", "child", "parent", "other"] },
        label: { type: "string", minLength: 1, maxLength: 40, description: "Short label e.g. Child 1 — not a legal full name if avoidable." },
        age_band: { type: "string", enum: ["under_6", "6_11", "12_17", "18_plus", "unknown"] },
        needs_school: { type: "boolean" },
        needs_visa: { type: "boolean" },
      },
      required: ["relationship", "label", "age_band"],
    },
    kind: "write",
    consequential: true,
    target: (args) => (typeof args.id === "string" ? `dep:${args.id.toLowerCase()}` : `dep-new:${String(args.label ?? "").toLowerCase()}`),
    async prepare(args, deps) {
      return {
        summary: say(deps.language, `Guardar dependente «${String(args.label).trim()}»`, `Save dependent “${String(args.label).trim()}”`),
      };
    },
    async run(args, deps) {
      const payload: Record<string, unknown> = {
        relationship: args.relationship,
        label: String(args.label).trim(),
        age_band: args.age_band,
        needs_school: args.needs_school === true,
        needs_visa: args.needs_visa !== false,
      };
      if (uuid(args.id)) payload.id = uuid(args.id);
      const result = await deps.rpc("journey_dependent_upsert", { p_payload: payload });
      requireOk(result, deps.language);
      console.log(JSON.stringify({ event: "panfilo_dependent_saved" }));
      return result.data;
    },
  },
  {
    name: "remove_dependent",
    description: "Removes one dependent from the journey. Needs confirmation.",
    input: {
      type: "object",
      properties: { id: { type: "string", pattern: ID }, label: { type: "string", maxLength: 40 } },
      required: ["id"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `dep-rm:${String(args.id ?? "").toLowerCase()}`,
    async prepare(args, deps) {
      const label = typeof args.label === "string" && args.label.trim() ? args.label.trim() : "dependent";
      return { summary: say(deps.language, `Remover dependente «${label}»`, `Remove dependent “${label}”`) };
    },
    async run(args, deps) {
      const result = await deps.rpc("journey_dependent_remove", { p_id: String(args.id).toLowerCase() });
      requireOk(result, deps.language);
      return result.data;
    },
  },
  {
    name: "apply_to_job",
    description: "Applies to an open HIMMIH Talent job. Needs confirmation. job_id from search_jobs. Optional short cover letter (no contacts/links).",
    input: {
      type: "object",
      properties: {
        job_id: { type: "string", pattern: ID },
        title: { type: "string", maxLength: 120, description: "Job title for the card." },
        cover_letter: { type: "string", maxLength: 2000 },
      },
      required: ["job_id"],
    },
    kind: "write",
    consequential: true,
    feature: "job_matching",
    target: (args) => `job-apply:${String(args.job_id ?? "").toLowerCase()}`,
    async prepare(args, deps) {
      const title = typeof args.title === "string" && args.title.trim() ? cleanItemText(args.title, 80) : "job";
      if (typeof args.cover_letter === "string" && args.cover_letter.trim()) {
        const { containsContactDetails, containsWebAddress } = await import("../../../src/lib/textSecurity");
        if (containsContactDetails(args.cover_letter) || containsWebAddress(args.cover_letter)) {
          throw new ToolError("invalid", say(deps.language, "A carta não pode ter contactos nem links.", "The cover letter cannot carry contacts or links."));
        }
      }
      return {
        summary: say(deps.language, `Candidatar-me a «${title}»`, `Apply to “${title}”`),
        args: {
          job_id: String(args.job_id).toLowerCase(),
          ...(title ? { title } : {}),
          ...(typeof args.cover_letter === "string" && args.cover_letter.trim() ? { cover_letter: args.cover_letter.trim() } : {}),
        },
      };
    },
    async run(args, deps) {
      const result = await deps.rpc("talent_apply", {
        p_job_id: String(args.job_id).toLowerCase(),
        p_cover_letter: typeof args.cover_letter === "string" ? args.cover_letter : null,
        p_cv_key: null,
      });
      requireOk(result, deps.language);
      console.log(JSON.stringify({ event: "panfilo_job_applied" }));
      return { ok: true, job_id: String(args.job_id).toLowerCase(), link: `/jobs/${String(args.job_id).toLowerCase()}` };
    },
  },
  {
    name: "save_listing",
    description: "Saves or unsaves a job or accommodation listing for the member. Needs confirmation. ids from search_jobs / search_accommodation.",
    input: {
      type: "object",
      properties: {
        item_type: { type: "string", enum: ["job", "accommodation"] },
        item_id: { type: "string", pattern: ID },
        title: { type: "string", maxLength: 120 },
        save: { type: "boolean", description: "true=save, false=unsave" },
      },
      required: ["item_type", "item_id", "save"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `save:${String(args.item_type)}:${String(args.item_id ?? "").toLowerCase()}:${args.save === false ? "0" : "1"}`,
    async prepare(args, deps) {
      const title = typeof args.title === "string" && args.title.trim() ? cleanItemText(args.title, 80) : String(args.item_type);
      const save = args.save !== false;
      return {
        summary: say(
          deps.language,
          save ? `Guardar «${title}»` : `Remover «${title}» dos guardados`,
          save ? `Save “${title}”` : `Remove “${title}” from saved`,
        ),
        args: { item_type: args.item_type, item_id: String(args.item_id).toLowerCase(), save, ...(title ? { title } : {}) },
      };
    },
    async run(args, deps) {
      const fn = args.save === false ? "member_unsave_item" : "member_save_item";
      const result = await deps.rpc(fn, { p_item_type: args.item_type, p_item_id: String(args.item_id).toLowerCase() });
      requireOk(result, deps.language);
      console.log(JSON.stringify({ event: "panfilo_listing_save", save: args.save !== false }));
      const path = args.item_type === "job" ? `/jobs/${String(args.item_id).toLowerCase()}` : `/accommodations/${String(args.item_id).toLowerCase()}`;
      return { ...(result.data as object), link: path };
    },
  },
  {
    name: "cancel_booking",
    description: "Cancels one of the member's future specialist or video bookings. Needs confirmation. booking_id from get_booking_status.",
    input: {
      type: "object",
      properties: {
        booking_id: { type: "string", pattern: ID },
        label: { type: "string", maxLength: 120 },
        reason: { type: "string", maxLength: 200 },
      },
      required: ["booking_id"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `booking-cancel:${String(args.booking_id ?? "").toLowerCase()}`,
    async prepare(args, deps) {
      const label = typeof args.label === "string" && args.label.trim() ? cleanItemText(args.label, 80) : "booking";
      return {
        summary: say(deps.language, `Cancelar marcação «${label}»`, `Cancel booking “${label}”`),
        args: {
          booking_id: String(args.booking_id).toLowerCase(),
          ...(label ? { label } : {}),
          ...(typeof args.reason === "string" && args.reason.trim() ? { reason: args.reason.trim() } : {}),
        },
      };
    },
    async run(args, deps) {
      const result = await deps.rpc("booking_cancel", {
        p_booking_id: String(args.booking_id).toLowerCase(),
        p_reason: typeof args.reason === "string" ? args.reason : null,
      });
      requireOk(result, deps.language);
      console.log(JSON.stringify({ event: "panfilo_booking_cancelled" }));
      return { ok: true, booking_id: String(args.booking_id).toLowerCase(), link: RESERVATIONS_PATH };
    },
  },
  {
    name: "reschedule_booking",
    description: "Reschedules a booking: cancels the old one and books the same service at a new free slot from get_service_slots. Needs confirmation.",
    input: {
      type: "object",
      properties: {
        booking_id: { type: "string", pattern: ID },
        service_id: { type: "string", pattern: ID },
        starts_at: { type: "string", pattern: INSTANT },
        mode: { type: "string", enum: ["standard", "video"] },
        label: { type: "string", maxLength: 120 },
      },
      required: ["booking_id", "service_id", "starts_at"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `booking-resched:${String(args.booking_id ?? "").toLowerCase()}`,
    async prepare(args, deps) {
      const startsMs = Date.parse(String(args.starts_at));
      if (!Number.isFinite(startsMs) || startsMs <= deps.now()) {
        throw new ToolError("invalid", say(deps.language, "Esse horário já não é válido.", "That time is no longer valid."));
      }
      const label = typeof args.label === "string" && args.label.trim() ? cleanItemText(args.label, 80) : "booking";
      return {
        summary: say(deps.language, `Remarcar «${label}»`, `Reschedule “${label}”`),
        args: {
          booking_id: String(args.booking_id).toLowerCase(),
          service_id: String(args.service_id).toLowerCase(),
          starts_at: new Date(startsMs).toISOString(),
          mode: args.mode === "video" ? "video" : "standard",
          ...(label ? { label } : {}),
        },
      };
    },
    async run(args, deps) {
      const result = await deps.rpc("booking_reschedule", {
        p_booking_id: String(args.booking_id).toLowerCase(),
        p_service_id: String(args.service_id).toLowerCase(),
        p_starts_at: args.starts_at,
        p_mode: args.mode === "video" ? "video" : "standard",
        p_note: null,
        p_customer_time_zone: deps.timeZone,
        p_reason: "reschedule",
      });
      requireOk(result, deps.language);
      console.log(JSON.stringify({ event: "panfilo_booking_rescheduled" }));
      return { ...(result.data as object), link: RESERVATIONS_PATH };
    },
  },
  {
    name: "attach_documents_to_quote_request",
    description: "Attaches 1–5 AI-approved journey documents (titles only for the specialist) to an open Modo PANFILO quote request. Needs confirmation. document_ids from get_document_checklist; request_id from get_quote_requests.",
    input: {
      type: "object",
      properties: {
        request_id: { type: "string", pattern: ID },
        document_ids: { type: "array", minItems: 1, maxItems: 5, items: { type: "string", pattern: ID } },
        ref: { type: "string", maxLength: 40 },
      },
      required: ["request_id", "document_ids"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `quote-docs:${String(args.request_id ?? "").toLowerCase()}`,
    async prepare(args, deps) {
      const ids = Array.isArray(args.document_ids) ? args.document_ids.map(String) : [];
      const ref = typeof args.ref === "string" && args.ref ? args.ref : "request";
      return {
        summary: say(deps.language, `Anexar ${ids.length} documento(s) ao pedido ${ref}`, `Attach ${ids.length} document(s) to request ${ref}`),
        args: { request_id: String(args.request_id).toLowerCase(), document_ids: ids.map((id) => id.toLowerCase()), ...(args.ref ? { ref: args.ref } : {}) },
      };
    },
    async run(args, deps) {
      const result = await deps.rpc("panfilo_request_attach_documents", {
        p_request_id: String(args.request_id).toLowerCase(),
        p_document_ids: (args.document_ids as string[]).map((id) => id.toLowerCase()),
      });
      requireOk(result, deps.language);
      console.log(JSON.stringify({ event: "panfilo_docs_attached_to_request" }));
      return { ...(result.data as object), link: PROPOSALS_PATH };
    },
  },
  {
    name: "register_for_event",
    description: "Registers the member for a HIMMIH event. Needs confirmation. event_id from platform finds /events.",
    input: {
      type: "object",
      properties: {
        event_id: { type: "string", pattern: ID },
        title: { type: "string", maxLength: 120 },
        contribution: { type: "number", minimum: 0, maximum: 100000 },
      },
      required: ["event_id"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `event-reg:${String(args.event_id ?? "").toLowerCase()}`,
    async prepare(args, deps) {
      const title = typeof args.title === "string" && args.title.trim() ? cleanItemText(args.title, 80) : "event";
      return {
        summary: say(deps.language, `Inscrever-me em «${title}»`, `Register for “${title}”`),
        args: {
          event_id: String(args.event_id).toLowerCase(),
          ...(title ? { title } : {}),
          ...(typeof args.contribution === "number" ? { contribution: args.contribution } : {}),
        },
      };
    },
    async run(args, deps) {
      const result = await deps.rpc("register_for_event", {
        p_event_id: String(args.event_id).toLowerCase(),
        p_contribution: typeof args.contribution === "number" ? args.contribution : null,
      });
      requireOk(result, deps.language);
      console.log(JSON.stringify({ event: "panfilo_event_registered" }));
      return { ...(result.data as object), event_id: String(args.event_id).toLowerCase(), link: `/eventos/${String(args.event_id).toLowerCase()}` };
    },
  },
  {
    name: "cancel_event_registration",
    description: "Cancels the member's event registration (status inscrito). Needs confirmation. registration_id from the event page / prior register result.",
    input: {
      type: "object",
      properties: {
        registration_id: { type: "string", pattern: ID },
        title: { type: "string", maxLength: 120 },
      },
      required: ["registration_id"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `event-cancel:${String(args.registration_id ?? "").toLowerCase()}`,
    async prepare(args, deps) {
      const title = typeof args.title === "string" && args.title.trim() ? cleanItemText(args.title, 80) : "event";
      return { summary: say(deps.language, `Cancelar inscrição em «${title}»`, `Cancel registration for “${title}”`) };
    },
    async run(args, deps) {
      const result = await deps.rpc("cancel_my_registration", { p_registration_id: String(args.registration_id).toLowerCase() });
      requireOk(result, deps.language);
      return { ok: true, registration_id: String(args.registration_id).toLowerCase() };
    },
  },
  {
    name: "save_market_product",
    description: "Adds a HIMMIH BUY product to the member's cart/saved. Needs confirmation. product_id from search_products.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string", pattern: ID },
        title: { type: "string", maxLength: 120 },
        cart_name: { type: "string", maxLength: 60 },
      },
      required: ["product_id"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `market-save:${String(args.product_id ?? "").toLowerCase()}`,
    async prepare(args, deps) {
      const title = typeof args.title === "string" && args.title.trim() ? cleanItemText(args.title, 80) : "product";
      return {
        summary: say(deps.language, `Adicionar «${title}» ao carrinho BUY`, `Add “${title}” to BUY cart`),
        args: {
          product_id: String(args.product_id).toLowerCase(),
          cart_name: typeof args.cart_name === "string" && args.cart_name.trim() ? args.cart_name.trim().slice(0, 60) : "Cart",
          ...(title ? { title } : {}),
        },
      };
    },
    async run(args, deps) {
      const result = await deps.rpc("save_market_item", {
        p_item_id: String(args.product_id).toLowerCase(),
        p_cart_name: typeof args.cart_name === "string" ? args.cart_name : "Cart",
      });
      requireOk(result, deps.language);
      console.log(JSON.stringify({ event: "panfilo_market_saved" }));
      return { ok: true, product_id: String(args.product_id).toLowerCase(), link: `/market/${String(args.product_id).toLowerCase()}` };
    },
  },
  {
    name: "buy_market_product",
    description: "Purchases a HIMMIH BUY product with the member's coins wallet (atomic checkout). Needs confirmation. Only when the member explicitly asks to buy. product_id from search_products.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string", pattern: ID },
        title: { type: "string", maxLength: 120 },
        quantity: { type: "integer", minimum: 1, maximum: 20 },
        delivery: { type: "string", enum: ["digital", "shipping", "pickup"] },
        shipping_address: { type: "string", maxLength: 400, description: "Only if delivery=shipping; member-provided." },
        contact_phone: { type: "string", maxLength: 40, description: "Only if required for shipping/pickup." },
      },
      required: ["product_id"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `market-buy:${String(args.product_id ?? "").toLowerCase()}`,
    async prepare(args, deps) {
      const title = typeof args.title === "string" && args.title.trim() ? cleanItemText(args.title, 80) : "product";
      if (args.delivery === "shipping" && !(typeof args.shipping_address === "string" && args.shipping_address.trim().length >= 8)) {
        throw new ToolError("invalid", say(deps.language, "Indica a morada de envio.", "Provide the shipping address."));
      }
      return {
        summary: say(deps.language, `Comprar «${title}» com coins`, `Buy “${title}” with coins`),
        args: {
          product_id: String(args.product_id).toLowerCase(),
          quantity: typeof args.quantity === "number" ? args.quantity : 1,
          ...(args.delivery ? { delivery: args.delivery } : {}),
          ...(typeof args.shipping_address === "string" ? { shipping_address: args.shipping_address.trim() } : {}),
          ...(typeof args.contact_phone === "string" ? { contact_phone: args.contact_phone.trim() } : {}),
          ...(title ? { title } : {}),
        },
      };
    },
    async run(args, deps) {
      const result = await deps.rpc("process_market_purchase", {
        item_id_param: String(args.product_id).toLowerCase(),
        shipping_address_param: typeof args.shipping_address === "string" ? args.shipping_address : null,
        contact_phone_param: typeof args.contact_phone === "string" ? args.contact_phone : null,
        quantity_param: typeof args.quantity === "number" ? args.quantity : 1,
        delivery_param: typeof args.delivery === "string" ? args.delivery : null,
      });
      requireOk(result, deps.language);
      console.log(JSON.stringify({ event: "panfilo_market_purchased" }));
      return { ...(result.data as object), product_id: String(args.product_id).toLowerCase(), link: `/market/${String(args.product_id).toLowerCase()}` };
    },
  },
  {
    name: "join_community_group",
    description: "Joins a public community group (max 20). Needs confirmation. Never quotes group messages. group_id from search_groups.",
    input: {
      type: "object",
      properties: {
        group_id: { type: "string", pattern: ID },
        name: { type: "string", maxLength: 120 },
      },
      required: ["group_id"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `group-join:${String(args.group_id ?? "").toLowerCase()}`,
    async prepare(args, deps) {
      const name = typeof args.name === "string" && args.name.trim() ? cleanItemText(args.name, 80) : "group";
      return {
        summary: say(deps.language, `Entrar no grupo «${name}»`, `Join group “${name}”`),
        args: { group_id: String(args.group_id).toLowerCase(), ...(name ? { name } : {}) },
      };
    },
    async run(args, deps) {
      const result = await deps.rpc("member_join_group", { p_group_id: String(args.group_id).toLowerCase() });
      requireOk(result, deps.language);
      console.log(JSON.stringify({ event: "panfilo_group_joined" }));
      return { ...(result.data as object), link: `/chat-group/${String(args.group_id).toLowerCase()}`, note: "Never quote community messages." };
    },
  },
  {
    name: "leave_community_group",
    description: "Leaves a community group. Needs confirmation. Never quotes messages.",
    input: {
      type: "object",
      properties: {
        group_id: { type: "string", pattern: ID },
        name: { type: "string", maxLength: 120 },
      },
      required: ["group_id"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `group-leave:${String(args.group_id ?? "").toLowerCase()}`,
    async prepare(args, deps) {
      const name = typeof args.name === "string" && args.name.trim() ? cleanItemText(args.name, 80) : "group";
      return { summary: say(deps.language, `Sair do grupo «${name}»`, `Leave group “${name}”`) };
    },
    async run(args, deps) {
      const result = await deps.rpc("member_leave_group", { p_group_id: String(args.group_id).toLowerCase() });
      requireOk(result, deps.language);
      return { ok: true, group_id: String(args.group_id).toLowerCase(), joined: false };
    },
  },
  {
    name: "book_travel_option",
    description: "Books a travel option from a contracted provider (flights/lodging/insurance/ground). Until a provider is contracted, refuses honestly — never invents. Needs confirmation when a provider exists.",
    input: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["flight", "lodging", "insurance", "ground"] },
        provider_option_id: { type: "string", maxLength: 120 },
        title: { type: "string", maxLength: 120 },
      },
      required: ["kind"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `travel-book:${String(args.kind)}:${String(args.provider_option_id ?? "none")}`,
    async prepare(args, deps) {
      const providers = deps.travelProviders().filter((p) => p.kinds.includes(args.kind as TravelKind));
      if (providers.length === 0) {
        throw new ToolError("unavailable", TRAVEL_PENDING_MESSAGE);
      }
      const bookable = providers.some((p) => typeof (p as { book?: unknown }).book === "function");
      if (!bookable) {
        throw new ToolError("unavailable", say(
          deps.language,
          "Há pesquisa de viagem, mas a reserva automática ainda não está ligada. Usa o link do fornecedor quando a pesquisa o devolver.",
          "Travel search exists, but automatic booking is not wired yet. Use the provider link when search returns one.",
        ));
      }
      const title = typeof args.title === "string" && args.title.trim() ? cleanItemText(args.title, 80) : String(args.kind);
      return { summary: say(deps.language, `Reservar viagem «${title}»`, `Book travel “${title}”`) };
    },
    async run(args, deps) {
      const providers = deps.travelProviders().filter((p) => p.kinds.includes(args.kind as TravelKind));
      const withBook = providers.find((p) => typeof (p as { book?: (id: string) => Promise<unknown> }).book === "function") as
        | (typeof providers[number] & { book: (id: string) => Promise<unknown> })
        | undefined;
      if (!withBook) throw new ToolError("unavailable", TRAVEL_PENDING_MESSAGE);
      const optionId = typeof args.provider_option_id === "string" ? args.provider_option_id : "";
      if (!optionId) throw new ToolError("invalid", say(deps.language, "Falta o id da opção.", "Missing option id."));
      const booked = await withBook.book(optionId);
      console.log(JSON.stringify({ event: "panfilo_travel_booked", provider: withBook.id }));
      return { ok: true, provider: withBook.id, result: booked };
    },
  },
] satisfies readonly ToolDefinition[]);
