import type { ToolCatalog } from "../../ai/toolTurn";
import { isConfirmationShape, mintConfirmation, verifyConfirmation } from "../../ai/tools/confirm";
import type { ToolRunOutcome } from "../../ai/tools/executor";
import type { ToolKind } from "../../ai/tools/registry";
import { toJsonSchema, validateInput, type ObjectSchema } from "../../ai/tools/schema";
import type { BusinessRpc } from "./usage";

/**
 * Panfilo.ai for business's typed tools — the Business Agent for ONE organization: emigration cases
 * (checklist, regs, HITL queue) plus commercial reads, and the one change it may propose (job draft).
 * Never the member's journey tools (worker/ai/tools/registry.ts), which act on a personal plan.
 *
 * EVERY TOOL RUNS AS THE MEMBER, with their own Business token, through the same database functions
 * the Business pages call: the role, the product switches and the plan are checked there exactly as
 * for a click, so a tool can never read what the member could not open themselves.
 *
 * WHAT THE MODEL READS is a projection (forModel): figures, products, jobs and professional facts —
 * never a candidate's, buyer's or employee's name, photo or contact. The talent search gives the
 * model each profile's link and professional facts; the person behind it is for the recruiter to
 * open, read and decide about.
 *
 * NOTHING CHANGES ON THE MODEL'S SAY-SO. Every write (a job, a product or an Ads campaign saved as a
 * DRAFT, never published) answers first with a proposal and a token bound to this member, this
 * organization and these exact arguments; it runs only when the member presses Confirm on the card
 * (POST /api/biz/panfilo/tool).
 */

/** "core": offered whatever products are on (the audience figures serve sales and hiring alike). */
export type BusinessProduct = "core" | "market" | "talent" | "relocation" | "ads";

export interface BusinessToolDeps {
  orgId: string;
  userId: string;
  language: string;
  /** A database function as the member (their Business token). */
  rpc: BusinessRpc;
}

export interface BusinessToolDefinition {
  name: string;
  description: string;
  input: ObjectSchema;
  kind: ToolKind;
  /** Runs only with the member's explicit confirmation. */
  consequential: boolean;
  /** The HIMMIH Business product it belongs to: offered only when that product is on for the member. */
  product: BusinessProduct;
  /** What a change acts on: one card per target in a conversation. */
  target?(args: Record<string, unknown>): string;
  /** Checks what could never work before the member is asked, and writes the card's headline. */
  prepare?(args: Record<string, unknown>, deps: BusinessToolDeps): Promise<{ summary: string }>;
  run(args: Record<string, unknown>, deps: BusinessToolDeps): Promise<unknown>;
  /** What the model reads of the result (the page gets the whole result). */
  forModel?(result: unknown): unknown;
}

export class BusinessToolError extends Error {
  constructor(readonly code: "unavailable" | "not_found" | "invalid", message: string) {
    super(message);
    this.name = "BusinessToolError";
  }
}

const ISO2 = "[A-Z]{2}";
const ISO3 = "[A-Z]{3}";
const MAX_ROWS = 25;
const LINK_OR_EMAIL = /(https?:\/\/|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i;

/** A database refusal as a tool outcome: the migrations' own words ("business: …"), or a generic one. */
function refusal(result: { status: number; data: any }): BusinessToolError {
  const code = String(result.data?.code ?? "");
  const msg = typeof result.data?.message === "string" ? result.data.message : "";
  const raw = msg.startsWith("business: ") ? msg.slice(10, 310) : msg.startsWith("ads: ") ? msg.slice(5, 305) : null;
  const own = raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : null;
  if (code === "P0002") return new BusinessToolError("not_found", own ?? "Not found.");
  if (["22023", "22001", "23514", "22P02"].includes(code)) return new BusinessToolError("invalid", own ?? "Some of the information is not valid.");
  return new BusinessToolError("unavailable", own ?? "This is unavailable right now.");
}

async function call(deps: BusinessToolDeps, fn: string, args: Record<string, unknown>): Promise<any> {
  let result: { ok: boolean; status: number; data: any };
  try {
    result = await deps.rpc(fn, { p_org_id: deps.orgId, ...args });
  } catch {
    throw new BusinessToolError("unavailable", "This is unavailable right now.");
  }
  if (!result.ok) throw refusal(result);
  return result.data;
}

/**
 * Minting a write card only when THIS member can act on the Ads account (org-linked +
 * ad_account_members + capability). Business ADMIN alone is not enough — otherwise the card
 * appears and confirm returns not_found.
 */
async function assertAdsAccountAccess(deps: BusinessToolDeps, accountId: unknown): Promise<void> {
  if (!isUuid(accountId)) throw new BusinessToolError("invalid", "Choose a linked Ads account");
  try {
    await call(deps, "business_ads_account_summary", { p_account_id: accountId });
  } catch (error) {
    if (error instanceof BusinessToolError && error.code === "not_found") {
      throw new BusinessToolError(
        "not_found",
        "You do not have access to this Ads account. Call get_ads_overview and pick one where can_draft_campaign is true.",
      );
    }
    throw error;
  }
}

const str = (value: unknown, max = 200): string | null => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : typeof value === "string" && value.trim() && Number.isFinite(Number(value)) ? Number(value) : null);
const day = (value: unknown): string | null => (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null);
const rows = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => !!row && typeof row === "object") : []);
const isUuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
function regulationForModel(result: unknown): Record<string, unknown> {
  const value = (result ?? {}) as Record<string, any>;
  const citations = rows(value.citations).slice(0, 8).map((row) => ({
    jurisdiction: str(row.jurisdiction, 2),
    authority: str(row.authority, 80),
    heading: str(row.heading, 160),
    excerpt: str(row.excerpt, 400),
    official_url: str(row.official_url, 240),
    version_label: str(row.version_label, 80),
    effective_from: day(row.effective_from),
    source_id: isUuid(row.source_id) ? row.source_id : null,
    section_id: isUuid(row.section_id) ? row.section_id : null,
  })).filter((row) => row.jurisdiction && row.version_label && row.effective_from && (row.official_url || row.source_id));
  return {
    status: citations.length > 0 ? str(value.status, 40) : (rows(value.citations).length > 0 ? "insufficient_citation" : "unknown_source"),
    message: str(value.message, 400),
    confidence: citations.length > 0 ? str(value.confidence, 20) : "unknown",
    requires_human_review: citations.length === 0 || value.requires_human_review === true,
    desk_link: "/advocacia/sala",
    disclaimer: str(value.disclaimer, 240),
    citations,
  };
}

const counts = (value: unknown): Record<string, number> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).flatMap(([key, n]) => (typeof n === "number" ? [[key.slice(0, 40), n]] : [])));
};
const strings = (value: unknown, max: number): string[] => (Array.isArray(value) ? value.flatMap((entry) => (typeof entry === "string" ? [entry.slice(0, 60)] : [])).slice(0, max) : []);

/** The card's headline for a draft job, in the member's language. */
function draftSummary(language: string, title: string): string {
  switch (language) {
    case "pt": return `Guardar a vaga «${title}» como rascunho em Vagas (não é publicada)`;
    case "fr": return `Enregistrer l’offre « ${title} » comme brouillon dans Offres (elle n’est pas publiée)`;
    case "es": return `Guardar la vacante «${title}» como borrador en Vacantes (no se publica)`;
    case "sw": return `Hifadhi nafasi ya kazi “${title}” kama rasimu katika Nafasi za kazi (haichapishwi)`;
    default: return `Save the job “${title}” as a draft in Jobs (it is not published)`;
  }
}

function productDraftSummary(language: string, name: string): string {
  switch (language) {
    case "pt": return `Guardar o produto «${name}» como rascunho na loja (não fica à venda)`;
    case "fr": return `Enregistrer le produit « ${name} » comme brouillon dans la boutique (il n’est pas en vente)`;
    case "es": return `Guardar el producto «${name}» como borrador en la tienda (no queda a la venta)`;
    case "sw": return `Hifadhi bidhaa “${name}” kama rasimu katika duka (haiuzwi)`;
    default: return `Save the product “${name}” as a draft in the shop (it is not on sale)`;
  }
}

function productUpdateSummary(language: string, name: string): string {
  switch (language) {
    case "pt": return `Atualizar o produto «${name}» na loja`;
    case "fr": return `Mettre à jour le produit « ${name} » dans la boutique`;
    case "es": return `Actualizar el producto «${name}» en la tienda`;
    case "sw": return `Sasisha bidhaa “${name}” katika duka`;
    default: return `Update the product “${name}” in the shop`;
  }
}

function productStatusSummary(language: string, name: string, status: string): string {
  const action = status === "active"
    ? { pt: "Publicar", fr: "Publier", es: "Publicar", sw: "Chapisha", en: "Publish" }
    : { pt: "Pausar", fr: "Mettre en pause", es: "Pausar", sw: "Sitisha", en: "Pause" };
  switch (language) {
    case "pt": return `${action.pt} o produto «${name}»`;
    case "fr": return `${action.fr} le produit « ${name} »`;
    case "es": return `${action.es} el producto «${name}»`;
    case "sw": return `${action.sw} bidhaa “${name}”`;
    default: return `${action.en} the product “${name}”`;
  }
}

const MARKET_SUBCATEGORIES = [
  "tenis_sapatilhas", "telemoveis_tecnologia", "moda_masculina", "moda_feminina", "relogios_acessorios",
  "computadores_tablets", "eletrodomesticos_cozinha", "perfumes_cosmeticos", "saude_suplementos",
  "desporto_fitness", "consolas_jogos", "joias_bijuteria", "livros_ebooks", "casa_jardim_decoracao",
  "malas_mochilas", "calcado_feminino", "auscultadores_colunas", "brinquedos_hobbies", "animais_estimacao",
  "ferramentas_bricolage", "camaras_fotografia", "acessorios_carros", "oculos_acessorios", "bebes_criancas", "outros",
] as const;

function buildProductListing(args: Record<string, unknown>): Record<string, unknown> {
  const digital = args.is_digital !== false;
  const listing: Record<string, unknown> = {
    name: args.name,
    description: args.description,
    subcategory: args.subcategory,
    price: args.price,
    currency: typeof args.currency === "string" ? args.currency : "E",
    is_digital: digital,
    condition: typeof args.condition === "string" ? args.condition : "new",
    brand: typeof args.brand === "string" ? args.brand : "",
  };
  if (!digital) {
    listing.location_country = args.location_country;
    listing.location_city = typeof args.location_city === "string" ? args.location_city : "";
    listing.stock = typeof args.stock === "number" ? args.stock : 1;
    listing.pickup_available = args.pickup_available !== false;
    listing.local_contact = args.local_contact === true;
    listing.shipping_options = Array.isArray(args.shipping_options) ? args.shipping_options : [];
  }
  return listing;
}

const PRODUCT_LISTING_FIELDS = {
  name: { type: "string", minLength: 3, maxLength: 150 },
  description: { type: "string", minLength: 10, maxLength: 5000 },
  subcategory: { type: "string", enum: [...MARKET_SUBCATEGORIES] },
  price: { type: "number", minimum: 0.1, maximum: 99999999.99 },
  currency: { type: "string", enum: ["E", "EUR", "USD", "GBP", "CHF", "BRL", "AOA", "XOF", "MZN", "CAD", "AUD", "JPY"], description: "E = PanfiloCoins (default)." },
  is_digital: { type: "boolean", description: "Digital product (no stock, no shipping). Default true." },
  condition: { type: "string", enum: ["new", "like_new", "used", "refurbished"] },
  brand: { type: "string", maxLength: 60 },
  location_country: { type: "string", pattern: ISO2, description: "Where a physical product is, ISO alpha-2." },
  location_city: { type: "string", maxLength: 80 },
  stock: { type: "integer", minimum: 0, maximum: 1000000 },
  pickup_available: { type: "boolean", description: "Physical: buyer can pick up. Default true when physical." },
  local_contact: { type: "boolean", description: "Physical: arrange delivery locally." },
  shipping_options: {
    type: "array",
    maxItems: 20,
    items: { type: "string", pattern: ISO2 },
    description: "Physical: destination countries for shipping, ISO alpha-2.",
  },
} as const;

function campaignDraftSummary(language: string, name: string): string {
  switch (language) {
    case "pt": return `Guardar a campanha «${name}» como rascunho (confirma neste chat; ainda não é publicada)`;
    case "fr": return `Enregistrer la campagne « ${name} » comme brouillon (confirmez ici ; elle n’est pas encore publiée)`;
    case "es": return `Guardar la campaña «${name}» como borrador (confirma en este chat; aún no se publica)`;
    case "sw": return `Hifadhi kampeni “${name}” kama rasimu (thibitisha hapa; bado haichapishwi)`;
    default: return `Save the campaign “${name}” as a draft (confirm in this chat; not published yet)`;
  }
}

function creativeDraftSummary(language: string, name: string): string {
  switch (language) {
    case "pt": return `Guardar o criativo «${name}» (carrega a imagem e confirma neste chat)`;
    case "fr": return `Enregistrer la création « ${name} » (téléversez l’image et confirmez ici)`;
    case "es": return `Guardar el creativo «${name}» (sube la imagen y confirma en este chat)`;
    case "sw": return `Hifadhi ubunifu “${name}” (pakia picha na thibitisha hapa)`;
    default: return `Save the creative “${name}” (upload the image and confirm in this chat)`;
  }
}

function attachCreativesSummary(language: string, count: number): string {
  switch (language) {
    case "pt": return `Associar ${count} criativo(s) à campanha em rascunho`;
    case "fr": return `Associer ${count} création(s) à la campagne brouillon`;
    case "es": return `Asociar ${count} creativo(s) a la campaña en borrador`;
    case "sw": return `Ambatisha ubunifu ${count} kwenye kampeni rasimu`;
    default: return `Attach ${count} creative(s) to the draft campaign`;
  }
}

function submitCampaignSummary(language: string, name: string): string {
  switch (language) {
    case "pt": return `Submeter a campanha «${name}» a revisão neste chat (pode reservar orçamento)`;
    case "fr": return `Soumettre la campagne « ${name} » à révision dans ce chat (peut réserver le budget)`;
    case "es": return `Enviar la campaña «${name}» a revisión en este chat (puede reservar presupuesto)`;
    case "sw": return `Wasilisha kampeni “${name}” kwa ukaguzi hapa kwenye gumzo (inaweza kuhifadhi bajeti)`;
    default: return `Submit the campaign “${name}” for review in this chat (may reserve budget)`;
  }
}

function pauseCampaignSummary(language: string, name: string, paused: boolean): string {
  if (paused) {
    switch (language) {
      case "pt": return `Pausar a campanha «${name}» neste chat`;
      case "fr": return `Mettre en pause la campagne « ${name} » dans ce chat`;
      case "es": return `Pausar la campaña «${name}» en este chat`;
      case "sw": return `Sitisha kampeni “${name}” hapa kwenye gumzo`;
      default: return `Pause the campaign “${name}” in this chat`;
    }
  }
  switch (language) {
    case "pt": return `Retomar a campanha «${name}» neste chat`;
    case "fr": return `Reprendre la campagne « ${name} » dans ce chat`;
    case "es": return `Reanudar la campaña «${name}» en este chat`;
    case "sw": return `Endeleza kampeni “${name}” hapa kwenye gumzo`;
    default: return `Resume the campaign “${name}” in this chat`;
  }
}

function withdrawCampaignSummary(language: string, name: string): string {
  switch (language) {
    case "pt": return `Retirar a campanha «${name}» da revisão / do ar neste chat`;
    case "fr": return `Retirer la campagne « ${name} » de la révision / de la diffusion dans ce chat`;
    case "es": return `Retirar la campaña «${name}» de la revisión / del aire en este chat`;
    case "sw": return `Ondoa kampeni “${name}” kutoka ukaguzi / hewani hapa`;
    default: return `Withdraw the campaign “${name}” from review / delivery in this chat`;
  }
}

function changeBudgetSummary(language: string, name: string, cents: number): string {
  const amount = (cents / 100).toFixed(2);
  switch (language) {
    case "pt": return `Alterar o orçamento da campanha «${name}» para ${amount} neste chat`;
    case "fr": return `Modifier le budget de la campagne « ${name} » à ${amount} dans ce chat`;
    case "es": return `Cambiar el presupuesto de la campaña «${name}» a ${amount} en este chat`;
    case "sw": return `Badilisha bajeti ya kampeni “${name}” kuwa ${amount} hapa`;
    default: return `Change the budget of campaign “${name}” to ${amount} in this chat`;
  }
}

function updateCampaignSummary(language: string, name: string): string {
  switch (language) {
    case "pt": return `Editar a campanha em rascunho «${name}» neste chat`;
    case "fr": return `Modifier la campagne brouillon « ${name} » dans ce chat`;
    case "es": return `Editar la campaña en borrador «${name}» en este chat`;
    case "sw": return `Hariri kampeni rasimu “${name}” hapa kwenye gumzo`;
    default: return `Edit the draft campaign “${name}” in this chat`;
  }
}

function updateCreativeSummary(language: string, name: string): string {
  switch (language) {
    case "pt": return `Editar o criativo «${name}» neste chat`;
    case "fr": return `Modifier la création « ${name} » dans ce chat`;
    case "es": return `Editar el creativo «${name}» en este chat`;
    case "sw": return `Hariri ubunifu “${name}” hapa kwenye gumzo`;
    default: return `Edit the creative “${name}” in this chat`;
  }
}

function linkAdsSummary(language: string, name: string, link: boolean): string {
  if (link) {
    switch (language) {
      case "pt": return `Ligar a conta Ads «${name}» a esta organização neste chat`;
      case "fr": return `Lier le compte Ads « ${name} » à cette organisation dans ce chat`;
      case "es": return `Vincular la cuenta Ads «${name}» a esta organización en este chat`;
      case "sw": return `Unganisha akaunti ya Ads “${name}” na shirika hili hapa`;
      default: return `Link Ads account “${name}” to this organization in this chat`;
    }
  }
  switch (language) {
    case "pt": return `Desligar a conta Ads «${name}» desta organização neste chat`;
    case "fr": return `Délier le compte Ads « ${name} » de cette organisation dans ce chat`;
    case "es": return `Desvincular la cuenta Ads «${name}» de esta organización en este chat`;
    case "sw": return `Tenganisha akaunti ya Ads “${name}” na shirika hili hapa`;
    default: return `Unlink Ads account “${name}” from this organization in this chat`;
  }
}

function verificationSummary(language: string, level: string): string {
  switch (language) {
    case "pt": return `Pedir verificação Ads «${level}» neste chat`;
    case "fr": return `Demander la vérification Ads « ${level} » dans ce chat`;
    case "es": return `Pedir verificación Ads «${level}» en este chat`;
    case "sw": return `Omba uthibitisho wa Ads “${level}” hapa`;
    default: return `Request Ads verification “${level}” in this chat`;
  }
}

function uuidList(value: unknown, max = 20): string[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) throw new BusinessToolError("invalid", "Check the page id list");
  const out: string[] = [];
  for (const entry of value.slice(0, max)) {
    if (typeof entry !== "string" || !isUuid(entry)) throw new BusinessToolError("invalid", "Page ids must be UUIDs");
    const id = entry.toLowerCase();
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

function buildCampaignDraft(args: Record<string, unknown>): Record<string, unknown> {
  const targeting: Record<string, string[]> = {};
  const destinations = iso2List(args.destination_countries);
  const current = iso2List(args.current_countries);
  const languages = langList(args.languages);
  const contexts = contextList(args.contexts);
  const engagedPages = uuidList(args.engaged_page_ids);
  if (destinations?.length) targeting.destination_countries = destinations;
  if (current?.length) targeting.current_countries = current;
  if (languages?.length) targeting.languages = languages;
  if (contexts?.length) targeting.contexts = contexts;
  if (engagedPages?.length) targeting.engaged_page_ids = engagedPages;
  return {
    name: String(args.name).trim(),
    objective: args.objective,
    budget_type: args.budget_type,
    budget_cents: args.budget_cents,
    start_at: typeof args.start_at === "string" && args.start_at ? args.start_at : null,
    end_at: typeof args.end_at === "string" && args.end_at ? args.end_at : null,
    ad_set: {
      placement_mode: "AUTO",
      placements: [],
      billing_event: "CPM",
      frequency_cap_per_day: 3,
      targeting,
    },
    creative_ids: Array.isArray(args.creative_ids) ? args.creative_ids.filter(isUuid).slice(0, 5) : [],
  };
}

const ISO_DATE = "^\\d{4}-\\d{2}-\\d{2}$";
const ADS_VERIFY_LEVELS = ["BASIC_VERIFIED", "BUSINESS_VERIFIED", "ENTERPRISE_VERIFIED"] as const;

const ADS_OBJECTIVES = ["REACH", "TRAFFIC", "PROFILE_VISITS", "POST_ENGAGEMENT", "MESSAGES", "LEADS", "VIDEO_VIEWS"] as const;
const ADS_CTAS = ["LEARN_MORE", "BOOK_NOW", "APPLY_NOW", "CONTACT_US", "SIGN_UP", "GET_QUOTE", "SEND_MESSAGE", "VIEW_PROFILE"] as const;
const ADS_CONTEXTS = [
  "ACCOMMODATION", "FLIGHTS", "IMMIGRATION_SERVICES", "INTERNATIONAL_EDUCATION", "LANGUAGE_COURSES",
  "MONEY_TRANSFER", "RELOCATION", "STUDY_ABROAD", "TELECOMMUNICATIONS", "TOURISM", "TRAINING",
  "TRANSPORT", "TRAVEL_INSURANCE", "TRAVEL_PLANNING", "WORK_ABROAD",
] as const;

function iso2List(value: unknown, max = 20): string[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) throw new BusinessToolError("invalid", "Check the country list");
  const out: string[] = [];
  for (const entry of value.slice(0, max)) {
    if (typeof entry !== "string" || !/^[A-Z]{2}$/.test(entry)) throw new BusinessToolError("invalid", "Countries must be ISO alpha-2 (e.g. PT, BR)");
    if (!out.includes(entry)) out.push(entry);
  }
  return out;
}

function langList(value: unknown, max = 12): string[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) throw new BusinessToolError("invalid", "Check the language list");
  const out: string[] = [];
  for (const entry of value.slice(0, max)) {
    if (typeof entry !== "string" || !/^[a-z]{2}$/.test(entry)) throw new BusinessToolError("invalid", "Languages must be ISO 639-1 (e.g. pt, en)");
    if (!out.includes(entry)) out.push(entry);
  }
  return out;
}

function contextList(value: unknown, max = 12): string[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) throw new BusinessToolError("invalid", "Check the interest list");
  const allowed = new Set<string>(ADS_CONTEXTS);
  const out: string[] = [];
  for (const entry of value.slice(0, max)) {
    if (typeof entry !== "string" || !allowed.has(entry)) throw new BusinessToolError("invalid", "Unknown interest for Ads targeting");
    if (!out.includes(entry)) out.push(entry);
  }
  return out;
}

const CASE_ID = { type: "string", pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$" } as const;

const DEFINITIONS: BusinessToolDefinition[] = [
  {
    name: "get_sales_overview",
    description: "The organization's shop on HIMMIH BUY in figures: products by status, orders by status, revenue (total and last 30 days), orders to fulfil, products low on stock and the best sellers. Use it before any sales analysis or sales strategy.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    product: "market",
    run: (_args, deps) => call(deps, "business_market_summary", {}),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      return {
        verified: value.verified === true,
        products_by_status: counts(value.listings),
        orders_by_status: counts(value.orders),
        revenue: { total: num(value.revenue?.total), last_30_days: num(value.revenue?.last_30_days), orders_30_days: num(value.revenue?.orders_30_days), units_30_days: num(value.revenue?.units_30_days) },
        orders_to_fulfil: num(value.to_fulfil),
        low_stock: rows(value.low_stock).slice(0, 10).map((row) => ({ name: str(row.name, 120), stock: num(row.stock), link: isUuid(row.id) ? `/market/${row.id}` : null })),
        best_sellers: rows(value.top_products).slice(0, 5).map((row) => ({ name: str(row.name, 120), sold: num(row.sales_count), link: isUuid(row.id) ? `/market/${row.id}` : null })),
      };
    },
  },
  {
    name: "list_products",
    description: "The organization's products on HIMMIH BUY (newest first, at most 25): name, status, price, currency, category, stock, units sold, rating and open orders. Optionally only one status.",
    input: {
      type: "object",
      properties: { status: { type: "string", enum: ["active", "draft", "paused", "sold_out", "archived"], description: "Only products in this status." } },
    },
    kind: "read",
    consequential: false,
    product: "market",
    run: (args, deps) => call(deps, "business_market_list_listings", { p_status: args.status ?? null }),
    forModel: (result) => {
      const all = rows(result);
      return {
        total: all.length,
        products: all.slice(0, MAX_ROWS).map((row) => ({
          name: str(row.name, 120),
          status: str(row.status, 20),
          price: num(row.price),
          currency: str(row.currency, 3),
          category: str(row.category, 60),
          digital: row.is_digital === true,
          stock: num(row.stock),
          sold: num(row.sales_count),
          rating: num(row.rating),
          country: str(row.location_country, 2),
          open_orders: num(row.open_orders),
          link: isUuid(row.id) ? `/market/${row.id}` : null,
        })),
      };
    },
  },
  {
    name: "get_hiring_overview",
    description: "The organization's jobs on HIMMIH Talent (at most 25): title, status, contract, workplace, country, city, dates, number of applications and applications by stage. Counts only, no candidate.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    product: "talent",
    run: (_args, deps) => call(deps, "business_talent_list_jobs", {}),
    forModel: (result) => {
      const all = rows(result);
      return {
        total: all.length,
        jobs: all.slice(0, MAX_ROWS).map((row) => ({
          title: str(row.title, 120),
          status: str(row.status, 12),
          employment_type: str(row.employment_type, 20),
          workplace: str(row.workplace, 12),
          country: str(row.country_code, 2),
          city: str(row.city, 80),
          published: day(row.published_at),
          closes: day(row.closes_at),
          applications: num(row.applications_count),
          by_stage: counts(row.stage_counts),
          link: isUuid(row.id) ? `/jobs/${row.id}` : null,
        })),
      };
    },
  },
  {
    name: "search_talents",
    description: "Searches HIMMIH Talent's profiles that chose to be discoverable by organizations (at most 10, most recently updated first) with the organization's filters. Each result is a link to the profile and professional facts (headline, skills, languages, current role, countries, relocation, visa sponsorship). Present them as found: never rank, score or judge a person.",
    input: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 80, description: "Words for skills, a job title or a headline (e.g. \"tour guide\", \"visa consultant\")." },
        country: { type: "string", pattern: ISO2, description: "Where the person lives, ISO 3166-1 alpha-2." },
        target_country: { type: "string", pattern: ISO2, description: "A country the person wants to work in, ISO alpha-2." },
        language: { type: "string", maxLength: 40, description: "A language the person speaks, in English (e.g. \"Spanish\")." },
        open_to_relocation: { type: "boolean", description: "Only people open to relocating." },
      },
    },
    kind: "read",
    consequential: false,
    product: "talent",
    run: (args, deps) => call(deps, "business_talent_search", {
      p_query: args.query ?? null,
      p_country: args.country ?? null,
      p_target: args.target_country ?? null,
      p_language: args.language ?? null,
      p_relocation: typeof args.open_to_relocation === "boolean" ? args.open_to_relocation : null,
      p_limit: 10,
    }),
    // No name, photo, company or city: the recruiter opens the profile and decides.
    forModel: (result) => {
      const found = rows(result);
      return {
        found: found.length,
        profiles: found.slice(0, 10).map((row) => ({
          link: isUuid(row.id) ? `/talents/${row.id}` : null,
          headline: str(row.headline, 160),
          current_role: str((row.experience as Record<string, unknown> | null)?.job_title, 120),
          skills: strings(row.skills, 6),
          languages: rows(row.languages).slice(0, 4).map((entry) => ({ language: str(entry.language, 40), level: str(entry.level, 12) })),
          lives_in: str(row.country_code, 2),
          target_countries: strings(row.target_country_codes, 6),
          open_to_relocation: row.open_to_relocation === true,
          needs_visa_sponsorship: row.needs_visa_sponsorship === true,
          remote: str(row.remote_availability, 20),
        })),
      };
    },
  },
  {
    name: "save_job_draft",
    description: "Proposes saving a job ad as a DRAFT in the organization's Jobs (never published: the team reviews and publishes it). The member confirms on a card first. No links, e-mails or contacts in the text: candidates apply through HIMMIH TRIP.",
    input: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 3, maxLength: 120 },
        description: { type: "string", minLength: 30, maxLength: 6000, description: "The full ad: the role, what the person will do, requirements, what the organization offers, how the hiring works." },
        employment_type: { type: "string", enum: ["FULL_TIME", "PART_TIME", "CONTRACT", "TEMPORARY", "INTERNSHIP", "VOLUNTEER"] },
        workplace: { type: "string", enum: ["ONSITE", "HYBRID", "REMOTE"] },
        country_code: { type: "string", pattern: ISO2, description: "Where the job is, ISO alpha-2." },
        city: { type: "string", maxLength: 120 },
        salary_min: { type: "integer", minimum: 0, maximum: 100000000 },
        salary_max: { type: "integer", minimum: 0, maximum: 100000000 },
        salary_currency: { type: "string", pattern: ISO3 },
        salary_period: { type: "string", enum: ["HOUR", "MONTH", "YEAR"] },
        visa_sponsorship: { type: "boolean" },
        relocation_support: { type: "boolean" },
      },
      required: ["title", "description", "employment_type", "workplace", "country_code"],
    },
    kind: "write",
    consequential: true,
    product: "talent",
    target: (args) => `job:${String(args.title ?? "").toLowerCase()}`,
    prepare: async (args, deps) => {
      const title = String(args.title ?? "");
      if (LINK_OR_EMAIL.test(`${title} ${String(args.description ?? "")}`)) {
        throw new BusinessToolError("invalid", "Jobs cannot contain links or e-mail addresses; candidates apply through HIMMIH TRIP");
      }
      const salary = args.salary_min !== undefined || args.salary_max !== undefined;
      if (salary && (args.salary_currency === undefined || args.salary_period === undefined
          || (typeof args.salary_min === "number" && typeof args.salary_max === "number" && args.salary_min > args.salary_max))) {
        throw new BusinessToolError("invalid", "Check the salary range, currency and period");
      }
      return { summary: draftSummary(deps.language, title) };
    },
    run: async (args, deps) => {
      const salary = args.salary_min !== undefined || args.salary_max !== undefined;
      const saved = await call(deps, "business_talent_save_job", {
        p_job_id: null,
        p_title: args.title,
        p_description: args.description,
        p_employment_type: args.employment_type,
        p_workplace: args.workplace,
        p_country_code: args.country_code,
        p_city: args.city ?? null,
        p_salary_min: salary ? args.salary_min ?? null : null,
        p_salary_max: salary ? args.salary_max ?? null : null,
        p_salary_currency: salary ? args.salary_currency : null,
        p_salary_period: salary ? args.salary_period : null,
        p_visa_sponsorship: args.visa_sponsorship === true,
        p_relocation_support: args.relocation_support === true,
        p_closes_at: null,
        p_details: null,
      });
      const id = (saved as { id?: unknown } | null)?.id;
      if (!isUuid(id)) throw new BusinessToolError("unavailable", "This is unavailable right now.");
      console.log(JSON.stringify({ event: "business_panfilo_job_draft_saved" }));
      return { id, status: "DRAFT", link: `/jobs/${id}/edit` };
    },
  },
  {
    name: "list_applications",
    description: "Applications to the organization's jobs (newest first, at most 25): stage, job title, whether a CV is attached, and a link. Never includes candidate names for the model — open the link to review a person.",
    input: {
      type: "object",
      properties: {
        job_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        stage: { type: "string", enum: ["APPLIED", "SCREENING", "INTERVIEW", "OFFER", "HIRED", "REJECTED", "WITHDRAWN"] },
      },
    },
    kind: "read",
    consequential: false,
    product: "talent",
    run: (args, deps) => call(deps, "business_talent_list_applications", {
      p_job_id: args.job_id ?? null,
      p_stage: args.stage ?? null,
    }),
    forModel: (result) => ({
      applications: rows(result).slice(0, MAX_ROWS).map((row) => {
        const job = (row.job ?? {}) as Record<string, unknown>;
        return {
          id: isUuid(row.id) ? row.id : null,
          stage: str(row.stage, 20),
          job_title: str(job.title, 120),
          job_id: isUuid(job.id) ? job.id : null,
          has_cv: row.has_cv === true,
          created: day(row.created_at),
          link: isUuid(row.id) && isUuid(job.id) ? `/jobs/${job.id}/applications/${row.id}` : null,
        };
      }),
    }),
  },
  {
    name: "get_application",
    description: "One application: stage, job, cover letter excerpt, CV flag, interview counts. Professional facts only for the model — never the candidate's name, city or contact. Open the link to review the person.",
    input: {
      type: "object",
      properties: {
        application_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
      },
      required: ["application_id"],
    },
    kind: "read",
    consequential: false,
    product: "talent",
    run: (args, deps) => call(deps, "business_talent_get_application", { p_application_id: args.application_id }),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      const job = (value.job ?? {}) as Record<string, unknown>;
      const candidate = (value.candidate ?? {}) as Record<string, unknown>;
      return {
        id: isUuid(value.id) ? value.id : null,
        stage: str(value.stage, 20),
        job_title: str(job.title, 120),
        job_status: str(job.status, 20),
        has_cv: value.has_cv === true,
        cover_letter_excerpt: str(value.cover_letter, 400),
        profession: str(candidate.profession, 80),
        languages: strings(candidate.spoken_languages, 6),
        interviews: rows(value.interviews).length,
        notes_count: rows(value.notes).length,
        link: isUuid(value.id) && isUuid(job.id) ? `/jobs/${job.id}/applications/${value.id}` : null,
      };
    },
  },
  {
    name: "evaluate_application",
    description: "Proposes saving a scorecard note on one application against the job requirements (never a ranking vs other people, never protected characteristics). The member confirms on a card. Body is the written scorecard.",
    input: {
      type: "object",
      properties: {
        application_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        job_title: { type: "string", minLength: 1, maxLength: 120, description: "Job title for the card (from get_application)." },
        scorecard: { type: "string", minLength: 30, maxLength: 4000, description: "Scorecard vs this job only: requirements met/missed, evidence from the application, open questions. No ranking vs others." },
      },
      required: ["application_id", "job_title", "scorecard"],
    },
    kind: "write",
    consequential: true,
    product: "talent",
    target: (args) => `app-eval:${String(args.application_id ?? "")}`,
    prepare: async (args, deps) => {
      const title = String(args.job_title ?? "").trim() || "job";
      switch (deps.language) {
        case "pt": return { summary: `Guardar avaliação da candidatura a «${title}» (só contra a vaga)` };
        case "fr": return { summary: `Enregistrer l’évaluation de la candidature pour « ${title} » (uniquement contre l’offre)` };
        case "es": return { summary: `Guardar evaluación de la candidatura a «${title}» (solo frente a la vacante)` };
        case "sw": return { summary: `Hifadhi tathmini ya maombi kwa “${title}” (dhidi ya nafasi pekee)` };
        default: return { summary: `Save evaluation of the application for “${title}” (against this job only)` };
      }
    },
    run: async (args, deps) => {
      const body = `Scorecard (vs job only):\n${String(args.scorecard).trim()}`;
      const saved = await call(deps, "business_talent_add_note", { p_application_id: args.application_id, p_body: body });
      const id = (saved as { id?: unknown } | null)?.id;
      console.log(JSON.stringify({ event: "business_panfilo_application_evaluated" }));
      return { note_id: isUuid(id) ? id : null, application_id: args.application_id };
    },
  },
  {
    name: "move_application_stage",
    description: "Proposes moving one application to another pipeline stage. The member confirms on a card. HIRED and REJECTED notify the candidate.",
    input: {
      type: "object",
      properties: {
        application_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        stage: { type: "string", enum: ["APPLIED", "SCREENING", "INTERVIEW", "OFFER", "HIRED", "REJECTED"] },
        job_title: { type: "string", minLength: 1, maxLength: 120 },
      },
      required: ["application_id", "stage", "job_title"],
    },
    kind: "write",
    consequential: true,
    product: "talent",
    target: (args) => `app-stage:${String(args.application_id ?? "")}:${String(args.stage ?? "")}`,
    prepare: async (args, deps) => {
      const title = String(args.job_title ?? "").trim();
      const stage = String(args.stage ?? "");
      switch (deps.language) {
        case "pt": return { summary: `Mover candidatura a «${title}» para ${stage}` };
        case "fr": return { summary: `Déplacer la candidature pour « ${title} » vers ${stage}` };
        case "es": return { summary: `Mover candidatura a «${title}» a ${stage}` };
        case "sw": return { summary: `Hamisha maombi ya “${title}” hadi ${stage}` };
        default: return { summary: `Move application for “${title}” to ${stage}` };
      }
    },
    run: async (args, deps) => {
      await call(deps, "business_talent_move_application", { p_application_id: args.application_id, p_stage: args.stage });
      console.log(JSON.stringify({ event: "business_panfilo_application_moved" }));
      return { application_id: args.application_id, stage: args.stage };
    },
  },
  {
    name: "publish_job",
    description: "Proposes publishing a DRAFT job (status OPEN). The member confirms on a card.",
    input: {
      type: "object",
      properties: {
        job_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        title: { type: "string", minLength: 1, maxLength: 120 },
      },
      required: ["job_id", "title"],
    },
    kind: "write",
    consequential: true,
    product: "talent",
    target: (args) => `job-publish:${String(args.job_id ?? "")}`,
    prepare: async (args, deps) => {
      const title = String(args.title ?? "").trim();
      switch (deps.language) {
        case "pt": return { summary: `Publicar a vaga «${title}»` };
        case "fr": return { summary: `Publier l’offre « ${title} »` };
        case "es": return { summary: `Publicar la vacante «${title}»` };
        case "sw": return { summary: `Chapisha nafasi “${title}”` };
        default: return { summary: `Publish the job “${title}”` };
      }
    },
    run: async (args, deps) => {
      await call(deps, "business_talent_set_job_status", { p_job_id: args.job_id, p_status: "OPEN" });
      console.log(JSON.stringify({ event: "business_panfilo_job_published" }));
      return { id: args.job_id, status: "OPEN", link: `/jobs/${args.job_id}` };
    },
  },
  {
    name: "save_product_draft",
    description: "Proposes saving a product as a DRAFT in the organization's HIMMIH BUY shop (never on sale: the team adds a photo and publishes it). The member confirms on a card first. Prefer a digital product when nothing needs shipping; for a physical one, say the country it is in and at least one of pickup, local contact or shipping_options.",
    input: {
      type: "object",
      properties: { ...PRODUCT_LISTING_FIELDS },
      required: ["name", "description", "subcategory", "price"],
    },
    kind: "write",
    consequential: true,
    product: "market",
    target: (args) => `product:${String(args.name ?? "").toLowerCase()}`,
    prepare: async (args, deps) => {
      const name = String(args.name ?? "");
      const digital = args.is_digital !== false;
      if (!digital && (typeof args.location_country !== "string" || !/^[A-Z]{2}$/.test(args.location_country))) {
        throw new BusinessToolError("invalid", "A physical product needs the country it is in (ISO alpha-2)");
      }
      return { summary: productDraftSummary(deps.language, name) };
    },
    run: async (args, deps) => {
      const saved = await call(deps, "business_market_save_listing", { p_item_id: null, p_listing: buildProductListing(args) });
      const id = (saved as { id?: unknown } | null)?.id;
      if (!isUuid(id)) throw new BusinessToolError("unavailable", "This is unavailable right now.");
      console.log(JSON.stringify({ event: "business_panfilo_product_draft_saved" }));
      return { id, status: "draft", link: `/market/${id}` };
    },
  },
  {
    name: "get_product",
    description: "One product of the organization's shop: status, price, stock, category, shipping flags and open orders by status. Call before update_product or publish_product.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
      },
      required: ["product_id"],
    },
    kind: "read",
    consequential: false,
    product: "market",
    run: (args, deps) => call(deps, "business_market_get_listing", { p_item_id: args.product_id }),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      return {
        id: isUuid(value.id) ? value.id : null,
        name: str(value.name, 150),
        status: str(value.status, 20),
        price: num(value.price),
        currency: str(value.currency, 3),
        category: str(value.subcategory ?? value.category, 60),
        digital: value.is_digital === true,
        stock: num(value.stock),
        sold: num(value.sales_count),
        country: str(value.location_country, 2),
        city: str(value.location_city, 80),
        has_photo: typeof value.image === "string" && value.image.length > 0,
        orders_by_status: counts(value.orders),
        link: isUuid(value.id) ? `/market/${value.id}` : null,
      };
    },
  },
  {
    name: "update_product",
    description: "Proposes updating an existing product (not archived). The member confirms on a card. Call get_product first. Does not publish.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        ...PRODUCT_LISTING_FIELDS,
      },
      required: ["product_id", "name", "description", "subcategory", "price"],
    },
    kind: "write",
    consequential: true,
    product: "market",
    target: (args) => `product-update:${String(args.product_id ?? "")}`,
    prepare: async (args, deps) => {
      const digital = args.is_digital !== false;
      if (!digital && (typeof args.location_country !== "string" || !/^[A-Z]{2}$/.test(args.location_country))) {
        throw new BusinessToolError("invalid", "A physical product needs the country it is in (ISO alpha-2)");
      }
      return { summary: productUpdateSummary(deps.language, String(args.name ?? "")) };
    },
    run: async (args, deps) => {
      const saved = await call(deps, "business_market_save_listing", {
        p_item_id: args.product_id,
        p_listing: buildProductListing(args),
      });
      const id = (saved as { id?: unknown } | null)?.id ?? args.product_id;
      const status = str((saved as { status?: unknown } | null)?.status, 20) ?? "draft";
      if (!isUuid(id)) throw new BusinessToolError("unavailable", "This is unavailable right now.");
      console.log(JSON.stringify({ event: "business_panfilo_product_updated" }));
      return { id, status, link: `/market/${id}` };
    },
  },
  {
    name: "publish_product",
    description: "Proposes publishing a draft/paused product (status active). Needs a photo on the product and a verified organization. The member confirms on a card.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        name: { type: "string", minLength: 1, maxLength: 150, description: "Product name for the confirmation card (from get_product)." },
      },
      required: ["product_id", "name"],
    },
    kind: "write",
    consequential: true,
    product: "market",
    target: (args) => `product-publish:${String(args.product_id ?? "")}`,
    prepare: async (args, deps) => ({ summary: productStatusSummary(deps.language, String(args.name ?? ""), "active") }),
    run: async (args, deps) => {
      const saved = await call(deps, "business_market_set_listing_status", { p_item_id: args.product_id, p_status: "active" });
      const id = (saved as { id?: unknown } | null)?.id ?? args.product_id;
      if (!isUuid(id)) throw new BusinessToolError("unavailable", "This is unavailable right now.");
      console.log(JSON.stringify({ event: "business_panfilo_product_published" }));
      return { id, status: "active", link: `/market/${id}` };
    },
  },
  {
    name: "pause_product",
    description: "Proposes pausing an active product (taken off sale, not archived). The member confirms on a card.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        name: { type: "string", minLength: 1, maxLength: 150, description: "Product name for the confirmation card (from get_product)." },
      },
      required: ["product_id", "name"],
    },
    kind: "write",
    consequential: true,
    product: "market",
    target: (args) => `product-pause:${String(args.product_id ?? "")}`,
    prepare: async (args, deps) => ({ summary: productStatusSummary(deps.language, String(args.name ?? ""), "paused") }),
    run: async (args, deps) => {
      const saved = await call(deps, "business_market_set_listing_status", { p_item_id: args.product_id, p_status: "paused" });
      const id = (saved as { id?: unknown } | null)?.id ?? args.product_id;
      if (!isUuid(id)) throw new BusinessToolError("unavailable", "This is unavailable right now.");
      console.log(JSON.stringify({ event: "business_panfilo_product_paused" }));
      return { id, status: "paused", link: `/market/${id}` };
    },
  },
  {
    name: "list_orders",
    description: "Orders for the organization's shop (newest first, at most 25): status, totals, product name, created date. Open ones only when open_only is true. Never includes buyer contact details for the model.",
    input: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["paid", "processing", "shipped", "delivered", "cancelled", "refunded"] },
        open_only: { type: "boolean", description: "Only paid, processing and shipped orders." },
      },
    },
    kind: "read",
    consequential: false,
    product: "market",
    run: (args, deps) => call(deps, "business_market_list_orders", {
      p_status: args.status ?? null,
      p_limit: 25,
      p_before: null,
      p_open: args.open_only === true,
    }),
    forModel: (result) => ({
      orders: rows(result).slice(0, MAX_ROWS).map((row) => ({
        id: isUuid(row.id) ? row.id : null,
        status: str(row.status, 20),
        total: num(row.total ?? row.amount ?? row.price),
        currency: str(row.currency, 3),
        product: str(row.item_name ?? row.product_name ?? (row.listing as Record<string, unknown> | undefined)?.name, 120),
        quantity: num(row.quantity),
        created: day(row.created_at),
        link: isUuid(row.id) ? `/market/orders/${row.id}` : null,
      })),
    }),
  },
  {
    name: "get_relocation_overview",
    description: "The organization's employee relocation cases in figures: cases by status and stage, linked and invited employees, open and overdue tasks, the budget, and the next arrivals (destination, date and stage — no names).",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    product: "relocation",
    run: (_args, deps) => call(deps, "business_relocation_summary", {}),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      return {
        cases_by_status: counts(value.cases),
        open_cases_by_stage: counts(value.stages),
        employees_linked: num(value.linked),
        employees_invited: num(value.invited),
        open_tasks: num(value.open_tasks),
        overdue_tasks: num(value.overdue_tasks),
        budget: { currency: str(value.budget?.currency, 3), total: num(value.budget?.total), other_currencies: num(value.budget?.other_currencies) },
        next_arrivals: rows(value.upcoming).slice(0, 5).map((row) => ({
          destination: str(row.destination_country, 2),
          date: day(row.target_date),
          stage: str(row.stage, 30),
          link: isUuid(row.id) ? `/advocacia/casos/${row.id}` : null,
        })),
      };
    },
  },
  {
    name: "list_relocation_cases",
    description: "Relocation cases of the organization (at most 25): destination, stage, status, open tasks — employee names omitted for the model; open the link to see them.",
    input: {
      type: "object",
      properties: { status: { type: "string", enum: ["open", "on_hold", "completed", "cancelled"] } },
    },
    kind: "read",
    consequential: false,
    product: "relocation",
    run: (args, deps) => call(deps, "business_relocation_list_cases", { p_status: args.status ?? null }),
    forModel: (result) => ({
      cases: rows(result).slice(0, MAX_ROWS).map((row) => ({
        id: isUuid(row.id) ? row.id : null,
        status: str(row.status, 20),
        stage: str(row.stage, 40),
        destination: str(row.destination_country, 2),
        city: str(row.destination_city, 80),
        target_date: day(row.target_date),
        open_tasks: num(row.open_tasks),
        link: isUuid(row.id) ? `/advocacia/casos/${row.id}` : null,
      })),
    }),
  },
  {
    name: "get_relocation_case",
    description: "One relocation case: organization stage/checklist plus, when the person has granted access, a summary of their Relocação dashboard (progress and document counts). Open the link for the full file.",
    input: {
      type: "object",
      properties: {
        case_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
      },
      required: ["case_id"],
    },
    kind: "read",
    consequential: false,
    product: "relocation",
    run: (args, deps) => call(deps, "business_relocation_get_case", { p_case_id: args.case_id }),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      const progress = (value.employee_progress ?? {}) as Record<string, unknown>;
      const dash = (value.shared_dashboard ?? null) as Record<string, any> | null;
      const dashTasks = (dash?.tasks ?? {}) as Record<string, unknown>;
      const dashDocs = (dash?.documents ?? {}) as Record<string, unknown>;
      return {
        id: isUuid(value.id) ? value.id : null,
        status: str(value.status, 20),
        stage: str(value.stage, 40),
        link_status: str(value.link_status, 20),
        destination: str(value.destination_country, 2),
        city: str(value.destination_city, 80),
        origin: str(value.origin_country, 2),
        target_date: day(value.target_date),
        tasks: rows(value.tasks).slice(0, 20).map((task) => ({
          title: str(task.title, 120),
          status: str(task.status, 20),
          due: day(task.due_date),
        })),
        employee_progress: value.employee_progress == null ? null : {
          stage: str(progress.stage, 40),
          tasks_total: num(progress.tasks_total),
          tasks_done: num(progress.tasks_done),
          progress_percent: num(progress.progress_percent),
        },
        shared_dashboard: dash == null ? null : {
          progress_percent: num(dashTasks.progress_percent),
          tasks_total: num(dashTasks.total),
          tasks_done: num(dashTasks.done),
          documents_total: num(dashDocs.total),
          documents_pending: num(dashDocs.pending),
        },
        link: isUuid(value.id) ? `/advocacia/casos/${value.id}` : null,
      };
    },
  },
  {
    name: "suggest_relocation_documents",
    description: "Suggests checklist documents/steps the organization should handle for a relocation case, from the case stage and destination — does not invent the person's private notes. Read-only guidance for the team.",
    input: {
      type: "object",
      properties: {
        case_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
      },
      required: ["case_id"],
    },
    kind: "read",
    consequential: false,
    product: "relocation",
    run: (args, deps) => call(deps, "business_relocation_get_case", { p_case_id: args.case_id }),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      const stage = str(value.stage, 40) ?? "unknown";
      const destination = str(value.destination_country, 2) ?? "??";
      const open = rows(value.tasks).filter((task) => task.status !== "done").map((task) => str(task.title, 120)).filter(Boolean);
      return {
        case_id: isUuid(value.id) ? value.id : null,
        stage,
        destination,
        open_checklist: open.slice(0, 15),
        suggested_org_steps: [
          `Confirm work authorization / visa path for ${destination} at stage ${stage}`,
          "Collect employment contract and offer letter drafts for legal review",
          "Align relocation package (travel, temporary housing, allowance) with policy",
          "Request employee consent for any document the org must file on their behalf",
          "Schedule kickoff with the employee using the case checklist (do not open their private journey files)",
        ],
        link: isUuid(value.id) ? `/advocacia/casos/${value.id}` : null,
        note: "Suggestions for the organization only; employee journey documents stay private.",
      };
    },
  },
  {
    name: "set_relocation_stage",
    description: "Proposes changing the stage of a relocation case. The member confirms on a card.",
    input: {
      type: "object",
      properties: {
        case_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        stage: { type: "string", minLength: 2, maxLength: 40 },
        label: { type: "string", minLength: 1, maxLength: 120, description: "Short label for the confirmation card (destination or employee role)." },
      },
      required: ["case_id", "stage", "label"],
    },
    kind: "write",
    consequential: true,
    product: "relocation",
    target: (args) => `reloc-stage:${String(args.case_id ?? "")}`,
    prepare: async (args, deps) => {
      const label = String(args.label ?? "").trim();
      const stage = String(args.stage ?? "");
      switch (deps.language) {
        case "pt": return { summary: `Atualizar estágio de relocação «${label}» para ${stage}` };
        case "fr": return { summary: `Mettre à jour l’étape de relocalisation « ${label} » vers ${stage}` };
        case "es": return { summary: `Actualizar etapa de reubicación «${label}» a ${stage}` };
        case "sw": return { summary: `Sasisha hatua ya kuhamia “${label}” hadi ${stage}` };
        default: return { summary: `Update relocation stage for “${label}” to ${stage}` };
      }
    },
    run: async (args, deps) => {
      await call(deps, "business_relocation_set_stage", { p_case_id: args.case_id, p_stage: args.stage });
      console.log(JSON.stringify({ event: "business_panfilo_relocation_stage_set" }));
      return { id: args.case_id, stage: args.stage, link: `/advocacia/casos/${args.case_id}` };
    },
  },
  {
    name: "get_ads_overview",
    description: "The organization's linked HIMMIH Ads accounts: id (needed for every Ads tool), name, status, currency, my_role, can_draft_campaign, campaigns_total, campaigns_by_status (DRAFT/ACTIVE/COMPLETED/… — never assume empty because active_campaigns is 0), creatives_total, ads_total, spend this month. Call this first. For save_campaign_draft / save_creative_draft and other Ads writes, ONLY use an account where can_draft_campaign is true (my_role set). Then list_ads_campaigns / list_ads_creatives / list_ads for the catalogue.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    product: "ads",
    run: (_args, deps) => call(deps, "business_ads_overview", {}),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      return {
        accounts: rows(value.accounts).slice(0, 10).map((row) => ({
          id: isUuid(row.id) ? row.id : null,
          name: str(row.name, 80),
          status: str(row.status, 20),
          currency: str(row.currency, 3),
          my_role: str(row.my_role, 40),
          active_campaigns: num(row.active_campaigns),
          campaigns_total: num(row.campaigns_total),
          campaigns_by_status: row.campaigns_by_status && typeof row.campaigns_by_status === "object" && !Array.isArray(row.campaigns_by_status)
            ? Object.fromEntries(Object.entries(row.campaigns_by_status as Record<string, unknown>).slice(0, 12).map(([k, v]) => [String(k).slice(0, 24), num(v)]))
            : {},
          creatives_total: num(row.creatives_total),
          ads_total: num(row.ads_total),
          spend_this_month_cents: num(row.spend_month_cents),
          can_draft_campaign: typeof row.my_role === "string" && row.my_role.length > 0,
        })),
        accounts_that_could_be_linked: rows(value.linkable).map((row) => ({
          id: isUuid(row.id) ? row.id : null,
          name: str(row.name, 80),
        })),
        note: "Write tools need can_draft_campaign=true on that account (you are on the Ads team). campaigns_total/creatives_total/ads_total are the catalogue; active_campaigns is only status ACTIVE. Use list_ads_campaigns, list_ads_creatives, list_ads next.",
      };
    },
  },
  {
    name: "list_ads_campaigns",
    description: "Campaigns on a linked Ads account (newest first, up to 50): id, name, status (DRAFT, ACTIVE, COMPLETED, …), objective, budget, version. Optional status filter. Call get_ads_overview first for account_id. Use before get_ads_campaign / attach / submit.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        status: {
          type: "string",
          enum: ["DRAFT", "PENDING_PAYMENT", "PENDING_REVIEW", "APPROVED", "ACTIVE", "REJECTED", "LIMITED", "PAUSED", "SUSPENDED", "COMPLETED"],
          description: "Optional: only this status.",
        },
      },
      required: ["account_id"],
    },
    kind: "read",
    consequential: false,
    product: "ads",
    run: (args, deps) => call(deps, "business_ads_list_campaigns", {
      p_account_id: args.account_id,
      p_status: args.status ?? null,
    }),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      return {
        campaigns: rows(value.items).slice(0, MAX_ROWS).map((row) => ({
          id: isUuid(row.id) ? row.id : null,
          name: str(row.name, 120),
          status: str(row.status, 30),
          objective: str(row.objective, 40),
          budget_type: str(row.budget_type, 20),
          budget_cents: num(row.budget_cents),
          currency: str(row.currency, 3),
          version: num(row.version),
          impressions: num(row.impressions),
          clicks: num(row.clicks),
        })),
      };
    },
  },
  {
    name: "list_ads",
    description: "Ads on a linked Ads account (each is a creative running in a campaign): creative name/headline/CTA/review, campaign name/status. Call get_ads_overview first for account_id.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
      },
      required: ["account_id"],
    },
    kind: "read",
    consequential: false,
    product: "ads",
    run: (args, deps) => call(deps, "business_ads_list_ads", { p_account_id: args.account_id }),
    forModel: (result) => ({
      ads: rows(result).slice(0, MAX_ROWS).map((row) => {
        const campaign = row.campaign && typeof row.campaign === "object" ? row.campaign as Record<string, unknown> : {};
        const creative = row.creative && typeof row.creative === "object" ? row.creative as Record<string, unknown> : {};
        return {
          id: isUuid(row.id) ? row.id : null,
          status: str(row.status, 30),
          campaign_id: isUuid(campaign.id) ? String(campaign.id) : null,
          campaign_name: str(campaign.name, 120),
          campaign_status: str(campaign.status, 30),
          creative_id: isUuid(creative.id) ? String(creative.id) : null,
          creative_name: str(creative.name, 80),
          headline: str(creative.headline, 60),
          cta: str(creative.cta, 40),
          review_status: str(creative.review_status, 20),
          format: str(creative.format, 20),
        };
      }),
    }),
  },
  {
    name: "save_campaign_draft",
    description: "Proposes saving a HIMMIH Ads campaign as a DRAFT on a linked advertiser account. The member confirms on a card in THIS chat. Not published or charged yet — next steps also stay in chat: save_creative_draft (upload on card), attach_creatives_to_campaign, then submit_campaign_draft when they ask to go live. Call get_ads_overview first for account_id. Creatives are not created here. Objectives: REACH/TRAFFIC/PROFILE_VISITS/POST_ENGAGEMENT (boost-style reach on posts), MESSAGES (chat with the linked HIMMIH page — creative CTA SEND_MESSAGE), LEADS (native lead form on HIMMIH — creative CTA SIGN_UP/CONTACT_US/GET_QUOTE), VIDEO_VIEWS. Retarget people who visited the org's HIMMIH page with engaged_page_ids (business page UUID). Website destination_url stays on every creative; site conversions use the himmih_click pixel.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}", description: "The linked Ads account id from get_ads_overview." },
        name: { type: "string", minLength: 2, maxLength: 120 },
        objective: { type: "string", enum: [...ADS_OBJECTIVES] },
        budget_type: { type: "string", enum: ["DAILY", "LIFETIME"] },
        budget_cents: { type: "integer", minimum: 100, maximum: 100000000, description: "Budget in cents of the account's currency (e.g. 5000 = 50.00)." },
        start_at: { type: "string", description: "ISO start (optional)." },
        end_at: { type: "string", description: "ISO end (optional; after start)." },
        destination_countries: { type: "array", items: { type: "string", pattern: ISO2 }, description: "Audience destination countries, ISO alpha-2." },
        current_countries: { type: "array", items: { type: "string", pattern: ISO2 }, description: "Where the audience is now, ISO alpha-2." },
        languages: { type: "array", items: { type: "string", pattern: "[a-z]{2}" }, description: "Audience languages, ISO 639-1." },
        contexts: {
          type: "array",
          items: { type: "string", enum: [...ADS_CONTEXTS] },
          description: "Travel/immigration interest categories for targeting.",
        },
        engaged_page_ids: {
          type: "array",
          items: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
          description: "Retargeting: HIMMIH Business page ids the reader already visited (usually this org's linked page). Empty = no retargeting filter.",
        },
      },
      required: ["account_id", "name", "objective", "budget_type", "budget_cents"],
    },
    kind: "write",
    consequential: true,
    product: "ads",
    target: (args) => `campaign:${String(args.account_id ?? "")}:${String(args.name ?? "").toLowerCase()}`,
    prepare: async (args, deps) => {
      await assertAdsAccountAccess(deps, args.account_id);
      const name = String(args.name ?? "").trim();
      if (!name) throw new BusinessToolError("invalid", "The campaign needs a name");
      iso2List(args.destination_countries);
      iso2List(args.current_countries);
      langList(args.languages);
      contextList(args.contexts);
      uuidList(args.engaged_page_ids);
      if (typeof args.start_at === "string" && typeof args.end_at === "string" && args.end_at <= args.start_at) {
        throw new BusinessToolError("invalid", "The end date must be after the start date");
      }
      return { summary: campaignDraftSummary(deps.language, name) };
    },
    run: async (args, deps) => {
      const saved = await call(deps, "business_ads_save_campaign_draft", {
        p_account_id: args.account_id,
        p_draft: buildCampaignDraft(args),
      });
      const id = (saved as { id?: unknown } | null)?.id;
      const accountId = (saved as { account_id?: unknown } | null)?.account_id ?? args.account_id;
      if (!isUuid(id) || !isUuid(accountId)) throw new BusinessToolError("unavailable", "This is unavailable right now.");
      console.log(JSON.stringify({ event: "business_panfilo_campaign_draft_saved" }));
      return { id, account_id: accountId, status: "DRAFT", surface: "ads" };
    },
  },
  {
    name: "list_ads_creatives",
    description: "Creatives already on a linked Ads account (the library): id, name, headline, CTA, review status, format. Call get_ads_overview first for account_id. Use before attach_creatives_to_campaign or when the member asks what creatives exist.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
      },
      required: ["account_id"],
    },
    kind: "read",
    consequential: false,
    product: "ads",
    run: (args, deps) => call(deps, "business_ads_list_creatives", { p_account_id: args.account_id }),
    forModel: (result) => ({
      creatives: rows(result).slice(0, MAX_ROWS).map((row) => ({
        id: isUuid(row.id) ? row.id : null,
        name: str(row.name, 80),
        headline: str(row.headline, 60),
        cta: str(row.cta, 40),
        review_status: str(row.review_status, 20),
        format: str(row.format, 20),
      })),
    }),
  },
  {
    name: "get_ads_campaign",
    description: "One campaign on a linked Ads account (any status): id, name, status, version (needed to attach, submit, edit, pause, budget), objective, budget, creative_ids, audience targeting from its ad set. Call list_ads_campaigns first for the id.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        campaign_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
      },
      required: ["account_id", "campaign_id"],
    },
    kind: "read",
    consequential: false,
    product: "ads",
    run: (args, deps) => call(deps, "business_ads_get_campaign", { p_account_id: args.account_id, p_campaign_id: args.campaign_id }),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      const campaign = value.campaign ?? {};
      const adSet = value.ad_set && typeof value.ad_set === "object" ? value.ad_set as Record<string, any> : {};
      const targeting = adSet.targeting && typeof adSet.targeting === "object" && !Array.isArray(adSet.targeting)
        ? adSet.targeting as Record<string, unknown>
        : {};
      return {
        id: isUuid(campaign.id) ? campaign.id : null,
        name: str(campaign.name, 120),
        status: str(campaign.status, 30),
        version: num(campaign.version),
        objective: str(campaign.objective, 40),
        budget_type: str(campaign.budget_type, 20),
        budget_cents: num(campaign.budget_cents),
        currency: str(campaign.currency, 3),
        creative_ids: Array.isArray(value.creative_ids) ? value.creative_ids.filter(isUuid).slice(0, 5) : [],
        account_id: isUuid(value.account_id) ? value.account_id : null,
        ad_set: {
          id: isUuid(adSet.id) ? adSet.id : null,
          placement_mode: str(adSet.placement_mode, 20),
          billing_event: str(adSet.billing_event, 20),
          frequency_cap_per_day: num(adSet.frequency_cap_per_day),
          destination_countries: strings(targeting.destination_countries, 20),
          current_countries: strings(targeting.current_countries, 20),
          languages: strings(targeting.languages, 20),
          contexts: strings(targeting.contexts, 20),
          engaged_page_ids: strings(targeting.engaged_page_ids, 20),
        },
      };
    },
  },
  {
    name: "save_creative_draft",
    description: "Proposes saving a new Ads creative. The member uploads the image and confirms on a card in THIS chat (media_asset_id is filled then). Does not publish; after this, attach_creatives_to_campaign then submit_campaign_draft stay in chat. CTA SEND_MESSAGE opens chat with the linked HIMMIH page owner (pair with objective MESSAGES). For LEADS use SIGN_UP/CONTACT_US/GET_QUOTE — the reader fills HIMMIH's native lead form (not advertiser HTML). destination_url (https website) is always required and stays available; outbound clicks mint himmih_click for the site conversion pixel.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        name: { type: "string", minLength: 2, maxLength: 120 },
        headline: { type: "string", minLength: 2, maxLength: 60 },
        primary_text: { type: "string", maxLength: 300 },
        cta: { type: "string", enum: [...ADS_CTAS] },
        destination_url: { type: "string", minLength: 12, maxLength: 500, description: "Public https:// destination." },
        media_asset_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}", description: "Filled after the member uploads the image on the card." },
      },
      required: ["account_id", "name", "headline", "cta", "destination_url"],
    },
    kind: "write",
    consequential: true,
    product: "ads",
    target: (args) => `creative:${String(args.account_id ?? "")}:${String(args.name ?? "").toLowerCase()}`,
    prepare: async (args, deps) => {
      await assertAdsAccountAccess(deps, args.account_id);
      const name = String(args.name ?? "").trim();
      if (!name) throw new BusinessToolError("invalid", "The creative needs a name");
      const destination = String(args.destination_url ?? "").trim();
      if (!/^https:\/\//i.test(destination)) throw new BusinessToolError("invalid", "The destination must be a public https:// address");
      return { summary: creativeDraftSummary(deps.language, name) };
    },
    run: async (args, deps) => {
      if (!isUuid(args.media_asset_id)) throw new BusinessToolError("invalid", "Upload an image for this ad on the card first");
      const saved = await call(deps, "business_ads_save_creative", {
        p_account_id: args.account_id,
        p_draft: {
          name: String(args.name).trim(),
          headline: String(args.headline).trim(),
          primary_text: typeof args.primary_text === "string" ? args.primary_text.trim() : "",
          cta: args.cta,
          destination_url: String(args.destination_url).trim(),
          media_asset_id: args.media_asset_id,
        },
      });
      const id = (saved as { id?: unknown } | null)?.id;
      const accountId = (saved as { account_id?: unknown } | null)?.account_id ?? args.account_id;
      if (!isUuid(id) || !isUuid(accountId)) throw new BusinessToolError("unavailable", "This is unavailable right now.");
      console.log(JSON.stringify({ event: "business_panfilo_creative_saved" }));
      return { id, account_id: accountId, surface: "ads" };
    },
  },
  {
    name: "attach_creatives_to_campaign",
    description: "Proposes attaching 1–5 existing creatives to a DRAFT campaign, confirmed on a card in THIS chat. Call get_ads_campaign first for version. Next: submit_campaign_draft in chat when they ask to go live.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        campaign_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        creative_ids: {
          type: "array",
          maxItems: 5,
          items: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        },
        expected_version: { type: "integer", minimum: 1, maximum: 1000000 },
      },
      required: ["account_id", "campaign_id", "creative_ids", "expected_version"],
    },
    kind: "write",
    consequential: true,
    product: "ads",
    target: (args) => `campaign-attach:${String(args.campaign_id ?? "")}`,
    prepare: async (args, deps) => {
      const ids = Array.isArray(args.creative_ids) ? args.creative_ids.filter(isUuid) : [];
      if (!ids.length) throw new BusinessToolError("invalid", "Choose between 1 and 5 creatives");
      return { summary: attachCreativesSummary(deps.language, ids.length) };
    },
    run: async (args, deps) => {
      const saved = await call(deps, "business_ads_attach_creatives", {
        p_account_id: args.account_id,
        p_campaign_id: args.campaign_id,
        p_creative_ids: args.creative_ids,
        p_expected_version: args.expected_version,
      });
      const id = (saved as { id?: unknown } | null)?.id ?? args.campaign_id;
      const accountId = (saved as { account_id?: unknown } | null)?.account_id ?? args.account_id;
      const version = (saved as { version?: unknown } | null)?.version;
      if (!isUuid(id) || !isUuid(accountId)) throw new BusinessToolError("unavailable", "This is unavailable right now.");
      console.log(JSON.stringify({ event: "business_panfilo_creatives_attached" }));
      return { id, account_id: accountId, version, status: "DRAFT", surface: "ads" };
    },
  },
  {
    name: "submit_campaign_draft",
    description: "Proposes submitting a DRAFT campaign for Ads review (may reserve budget). Confirmed on a card in THIS chat — do not send the member to the Ads UI. Call get_ads_campaign first for name and version.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        campaign_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        expected_version: { type: "integer", minimum: 1, maximum: 1000000 },
        name: { type: "string", minLength: 1, maxLength: 120, description: "Campaign name for the confirmation card (from get_ads_campaign)." },
      },
      required: ["account_id", "campaign_id", "expected_version", "name"],
    },
    kind: "write",
    consequential: true,
    product: "ads",
    target: (args) => `campaign-submit:${String(args.campaign_id ?? "")}`,
    prepare: async (args, deps) => ({ summary: submitCampaignSummary(deps.language, String(args.name ?? "").trim() || "campaign") }),
    run: async (args, deps) => {
      const saved = await call(deps, "business_ads_submit_campaign", {
        p_account_id: args.account_id,
        p_campaign_id: args.campaign_id,
        p_expected_version: args.expected_version,
      });
      const id = (saved as { id?: unknown } | null)?.id ?? args.campaign_id;
      const accountId = (saved as { account_id?: unknown } | null)?.account_id ?? args.account_id;
      const status = str((saved as { status?: unknown } | null)?.status, 40) ?? "PENDING_REVIEW";
      if (!isUuid(id) || !isUuid(accountId)) throw new BusinessToolError("unavailable", "This is unavailable right now.");
      console.log(JSON.stringify({ event: "business_panfilo_campaign_submitted" }));
      return { id, account_id: accountId, status, surface: "ads" };
    },
  },
  {
    name: "list_ads_ad_sets",
    description: "Ad sets (placements + audience targeting) on a linked Ads account: campaign name/status, placements, destination/current countries, languages, contexts. This is the Ads 'públicos' / audience view. Call get_ads_overview first for account_id.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
      },
      required: ["account_id"],
    },
    kind: "read",
    consequential: false,
    product: "ads",
    run: (args, deps) => call(deps, "business_ads_list_ad_sets", { p_account_id: args.account_id }),
    forModel: (result) => ({
      ad_sets: rows(result).slice(0, MAX_ROWS).map((row) => {
        const campaign = row.campaign && typeof row.campaign === "object" ? row.campaign as Record<string, unknown> : {};
        const targeting = row.targeting && typeof row.targeting === "object" && !Array.isArray(row.targeting)
          ? row.targeting as Record<string, unknown>
          : {};
        return {
          id: isUuid(row.id) ? row.id : null,
          name: str(row.name, 120),
          placement_mode: str(row.placement_mode, 20),
          placements: strings(row.placements, 12),
          billing_event: str(row.billing_event, 20),
          frequency_cap_per_day: num(row.frequency_cap_per_day),
          ad_count: num(row.ad_count),
          campaign_id: isUuid(campaign.id) ? String(campaign.id) : null,
          campaign_name: str(campaign.name, 120),
          campaign_status: str(campaign.status, 30),
          destination_countries: strings(targeting.destination_countries, 20),
          current_countries: strings(targeting.current_countries, 20),
          languages: strings(targeting.languages, 20),
          contexts: strings(targeting.contexts, 20),
          engaged_page_ids: strings(targeting.engaged_page_ids, 20),
        };
      }),
    }),
  },
  {
    name: "list_ads_leads",
    description: "Lead form submissions on a linked Ads account (newest first): id, campaign_id, full_name, email, phone, created_at. Only for campaigns with objective LEADS (native HIMMIH form). Call get_ads_overview first for account_id. Use when the member asks for contacts / leads / formulários.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        limit: { type: "integer", minimum: 1, maximum: 100, description: "Default 50." },
      },
      required: ["account_id"],
    },
    kind: "read",
    consequential: false,
    product: "ads",
    run: (args, deps) => call(deps, "business_ads_list_leads", {
      p_account_id: args.account_id,
      p_limit: typeof args.limit === "number" ? args.limit : 50,
      p_offset: 0,
    }),
    forModel: (result) => ({
      leads: rows(result).slice(0, MAX_ROWS).map((row) => ({
        id: isUuid(row.id) ? row.id : null,
        campaign_id: isUuid(row.campaign_id) ? row.campaign_id : null,
        full_name: str(row.full_name, 120),
        email: str(row.email, 254),
        phone: str(row.phone, 40),
        created_at: str(row.created_at, 40),
      })),
    }),
  },
  {
    name: "get_ads_report",
    description: "Performance report for a linked Ads account between two dates (inclusive): impressions, clicks, spend, by day/campaign when available. Call get_ads_overview first. Optional campaign_id or placement filter.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        from: { type: "string", pattern: ISO_DATE, description: "Start date YYYY-MM-DD." },
        to: { type: "string", pattern: ISO_DATE, description: "End date YYYY-MM-DD." },
        campaign_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        placement: { type: "string", maxLength: 40 },
      },
      required: ["account_id", "from", "to"],
    },
    kind: "read",
    consequential: false,
    product: "ads",
    run: (args, deps) => {
      if (String(args.to) < String(args.from)) throw new BusinessToolError("invalid", "The end date must be on or after the start date");
      return call(deps, "business_ads_report", {
        p_account_id: args.account_id,
        p_from: args.from,
        p_to: args.to,
        p_campaign_id: args.campaign_id ?? null,
        p_placement: typeof args.placement === "string" && args.placement.trim() ? args.placement.trim().slice(0, 40) : null,
      });
    },
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      return {
        from: day(value.from) ?? day(value.p_from),
        to: day(value.to) ?? day(value.p_to),
        totals: value.totals && typeof value.totals === "object" && !Array.isArray(value.totals)
          ? {
            impressions: num((value.totals as Record<string, unknown>).impressions),
            clicks: num((value.totals as Record<string, unknown>).clicks),
            spend_cents: num((value.totals as Record<string, unknown>).spend_cents),
            reach: num((value.totals as Record<string, unknown>).reach),
          }
          : {
            impressions: num(value.impressions),
            clicks: num(value.clicks),
            spend_cents: num(value.spend_cents),
          },
        rows: rows(value.rows ?? value.days ?? value.items).slice(0, MAX_ROWS).map((row) => ({
          day: day(row.day) ?? day(row.date),
          campaign_id: isUuid(row.campaign_id) ? row.campaign_id : null,
          campaign_name: str(row.campaign_name ?? row.name, 120),
          impressions: num(row.impressions),
          clicks: num(row.clicks),
          spend_cents: num(row.spend_cents),
          placement: str(row.placement, 40),
        })),
      };
    },
  },
  {
    name: "get_ads_billing",
    description: "Billing overview for a linked Ads account: available, reserved, spent balances (cents), currency. Call get_ads_overview first. Does not move money.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
      },
      required: ["account_id"],
    },
    kind: "read",
    consequential: false,
    product: "ads",
    run: (args, deps) => call(deps, "business_ads_billing_overview", { p_account_id: args.account_id }),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      const ledger = value.ledger && typeof value.ledger === "object" ? value.ledger as Record<string, unknown> : value;
      return {
        currency: str(value.currency ?? ledger.currency, 3),
        available_cents: num(ledger.available_cents),
        reserved_cents: num(ledger.reserved_cents),
        spent_cents: num(ledger.spent_cents),
        deposited_cents: num(ledger.deposited_cents),
      };
    },
  },
  {
    name: "list_ads_team",
    description: "Ads account team roles (OWNER/ADMIN/…) and count — never names or contacts. Call get_ads_overview first.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
      },
      required: ["account_id"],
    },
    kind: "read",
    consequential: false,
    product: "ads",
    run: (args, deps) => call(deps, "business_ads_list_members", { p_account_id: args.account_id }),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      const members = rows(value.members ?? result);
      const byRole: Record<string, number> = {};
      let myRole: string | null = null;
      for (const row of members.slice(0, 50)) {
        const role = str(row.role, 40);
        if (role) byRole[role] = (byRole[role] ?? 0) + 1;
        if (row.is_me === true && role) myRole = role;
      }
      return { member_count: members.length, roles: byRole, my_role: myRole, note: "Roles only — never names or contacts." };
    },
  },
  {
    name: "get_ads_account",
    description: "Linked Ads account summary: status, currency, verification level/status, role. Call get_ads_overview first. Use before request_ads_verification.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
      },
      required: ["account_id"],
    },
    kind: "read",
    consequential: false,
    product: "ads",
    run: (args, deps) => call(deps, "business_ads_account_summary", { p_account_id: args.account_id }),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      const account = value.account && typeof value.account === "object" ? value.account as Record<string, unknown> : value;
      const verification = value.verification && typeof value.verification === "object"
        ? value.verification as Record<string, unknown>
        : (account.verification && typeof account.verification === "object" ? account.verification as Record<string, unknown> : {});
      return {
        id: isUuid(account.id) ? account.id : null,
        name: str(account.name, 80),
        status: str(account.status, 20),
        currency: str(account.currency, 3),
        my_role: str(value.my_role ?? account.my_role, 40),
        verification_level: str(verification.level ?? account.verification_level, 40),
        verification_status: str(verification.status ?? account.verification_status, 40),
      };
    },
  },
  {
    name: "pause_ads_campaign",
    description: "Proposes pausing or resuming an existing Ads campaign. Confirmed on a card in THIS chat after the member asks. Call get_ads_campaign first for name/status. paused=true pauses; paused=false resumes.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        campaign_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        paused: { type: "boolean" },
        name: { type: "string", minLength: 1, maxLength: 120, description: "Campaign name for the confirmation card." },
      },
      required: ["account_id", "campaign_id", "paused", "name"],
    },
    kind: "write",
    consequential: true,
    product: "ads",
    target: (args) => `campaign-pause:${String(args.campaign_id ?? "")}:${args.paused === true ? "1" : "0"}`,
    prepare: async (args, deps) => ({
      summary: pauseCampaignSummary(deps.language, String(args.name ?? "").trim() || "campaign", args.paused === true),
    }),
    run: async (args, deps) => {
      const saved = await call(deps, "business_ads_set_campaign_paused", {
        p_account_id: args.account_id,
        p_campaign_id: args.campaign_id,
        p_paused: args.paused === true,
      });
      const id = (saved as { id?: unknown } | null)?.id ?? args.campaign_id;
      const accountId = (saved as { account_id?: unknown } | null)?.account_id ?? args.account_id;
      if (!isUuid(id) || !isUuid(accountId)) throw new BusinessToolError("unavailable", "This is unavailable right now.");
      console.log(JSON.stringify({ event: "business_panfilo_campaign_paused", paused: args.paused === true }));
      return { id, account_id: accountId, paused: args.paused === true, surface: "ads" };
    },
  },
  {
    name: "withdraw_ads_campaign",
    description: "Proposes withdrawing an Ads campaign from review or delivery (Ads rules apply). Confirmed on a card in THIS chat when the member asks. Call get_ads_campaign first.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        campaign_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        name: { type: "string", minLength: 1, maxLength: 120 },
      },
      required: ["account_id", "campaign_id", "name"],
    },
    kind: "write",
    consequential: true,
    product: "ads",
    target: (args) => `campaign-withdraw:${String(args.campaign_id ?? "")}`,
    prepare: async (args, deps) => ({
      summary: withdrawCampaignSummary(deps.language, String(args.name ?? "").trim() || "campaign"),
    }),
    run: async (args, deps) => {
      const saved = await call(deps, "business_ads_withdraw_campaign", {
        p_account_id: args.account_id,
        p_campaign_id: args.campaign_id,
      });
      const id = (saved as { id?: unknown } | null)?.id ?? args.campaign_id;
      const accountId = (saved as { account_id?: unknown } | null)?.account_id ?? args.account_id;
      if (!isUuid(id) || !isUuid(accountId)) throw new BusinessToolError("unavailable", "This is unavailable right now.");
      console.log(JSON.stringify({ event: "business_panfilo_campaign_withdrawn" }));
      return { id, account_id: accountId, surface: "ads" };
    },
  },
  {
    name: "change_ads_campaign_budget",
    description: "Proposes changing the budget (cents) of an existing campaign. Confirmed on a card in THIS chat. Call get_ads_campaign first for name and expected_version. For full draft edits use update_ads_campaign (DRAFT/REJECTED only).",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        campaign_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        budget_cents: { type: "integer", minimum: 100, maximum: 100000000 },
        expected_version: { type: "integer", minimum: 1, maximum: 1000000 },
        name: { type: "string", minLength: 1, maxLength: 120 },
      },
      required: ["account_id", "campaign_id", "budget_cents", "expected_version", "name"],
    },
    kind: "write",
    consequential: true,
    product: "ads",
    target: (args) => `campaign-budget:${String(args.campaign_id ?? "")}`,
    prepare: async (args, deps) => ({
      summary: changeBudgetSummary(deps.language, String(args.name ?? "").trim() || "campaign", Number(args.budget_cents) || 0),
    }),
    run: async (args, deps) => {
      const saved = await call(deps, "business_ads_change_campaign_budget", {
        p_account_id: args.account_id,
        p_campaign_id: args.campaign_id,
        p_budget_cents: args.budget_cents,
        p_expected_version: args.expected_version,
      });
      const id = (saved as { id?: unknown } | null)?.id ?? args.campaign_id;
      const accountId = (saved as { account_id?: unknown } | null)?.account_id ?? args.account_id;
      if (!isUuid(id) || !isUuid(accountId)) throw new BusinessToolError("unavailable", "This is unavailable right now.");
      console.log(JSON.stringify({ event: "business_panfilo_campaign_budget_changed" }));
      return { id, account_id: accountId, budget_cents: args.budget_cents, surface: "ads" };
    },
  },
  {
    name: "update_ads_campaign",
    description: "Proposes editing an existing DRAFT/REJECTED/PENDING_PAYMENT campaign (name, objective, budget, audience). Confirmed on a card in THIS chat when the member asks. Call get_ads_campaign first for expected_version and current fields; pass the full intended draft. ACTIVE campaigns: use pause_ads_campaign / change_ads_campaign_budget / withdraw_ads_campaign instead.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        campaign_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        expected_version: { type: "integer", minimum: 1, maximum: 1000000 },
        name: { type: "string", minLength: 2, maxLength: 120 },
        objective: { type: "string", enum: [...ADS_OBJECTIVES] },
        budget_type: { type: "string", enum: ["DAILY", "LIFETIME"] },
        budget_cents: { type: "integer", minimum: 100, maximum: 100000000 },
        start_at: { type: "string" },
        end_at: { type: "string" },
        destination_countries: { type: "array", items: { type: "string", pattern: ISO2 } },
        current_countries: { type: "array", items: { type: "string", pattern: ISO2 } },
        languages: { type: "array", items: { type: "string", pattern: "[a-z]{2}" } },
        contexts: { type: "array", items: { type: "string", enum: [...ADS_CONTEXTS] } },
        engaged_page_ids: {
          type: "array",
          items: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
          description: "Retargeting: HIMMIH Business page ids already visited.",
        },
        creative_ids: {
          type: "array",
          maxItems: 5,
          items: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        },
      },
      required: ["account_id", "campaign_id", "expected_version", "name", "objective", "budget_type", "budget_cents"],
    },
    kind: "write",
    consequential: true,
    product: "ads",
    target: (args) => `campaign-update:${String(args.campaign_id ?? "")}`,
    prepare: async (args, deps) => {
      iso2List(args.destination_countries);
      iso2List(args.current_countries);
      langList(args.languages);
      contextList(args.contexts);
      uuidList(args.engaged_page_ids);
      if (typeof args.start_at === "string" && typeof args.end_at === "string" && args.end_at && args.start_at && args.end_at <= args.start_at) {
        throw new BusinessToolError("invalid", "The end date must be after the start date");
      }
      return { summary: updateCampaignSummary(deps.language, String(args.name ?? "").trim()) };
    },
    run: async (args, deps) => {
      const saved = await call(deps, "business_ads_update_campaign", {
        p_account_id: args.account_id,
        p_campaign_id: args.campaign_id,
        p_expected_version: args.expected_version,
        p_draft: buildCampaignDraft(args),
      });
      const id = (saved as { id?: unknown } | null)?.id ?? args.campaign_id;
      const accountId = (saved as { account_id?: unknown } | null)?.account_id ?? args.account_id;
      if (!isUuid(id) || !isUuid(accountId)) throw new BusinessToolError("unavailable", "This is unavailable right now.");
      console.log(JSON.stringify({ event: "business_panfilo_campaign_updated" }));
      return { id, account_id: accountId, status: "DRAFT", surface: "ads" };
    },
  },
  {
    name: "update_ads_creative",
    description: "Proposes editing an existing saved creative (name, headline, text, CTA, destination; optional new image on the card). Confirmed in THIS chat when the member asks. Call list_ads_creatives first. Omit media_asset_id to keep the current image.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        creative_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        name: { type: "string", minLength: 2, maxLength: 120 },
        headline: { type: "string", minLength: 2, maxLength: 60 },
        primary_text: { type: "string", maxLength: 300 },
        cta: { type: "string", enum: [...ADS_CTAS] },
        destination_url: { type: "string", minLength: 12, maxLength: 500 },
        media_asset_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}", description: "Optional: new image after upload on the card." },
      },
      required: ["account_id", "creative_id", "name", "headline", "cta", "destination_url"],
    },
    kind: "write",
    consequential: true,
    product: "ads",
    target: (args) => `creative-update:${String(args.creative_id ?? "")}`,
    prepare: async (args, deps) => {
      const destination = String(args.destination_url ?? "").trim();
      if (!/^https:\/\//i.test(destination)) throw new BusinessToolError("invalid", "The destination must be a public https:// address");
      return { summary: updateCreativeSummary(deps.language, String(args.name ?? "").trim()) };
    },
    run: async (args, deps) => {
      const draft: Record<string, unknown> = {
        name: String(args.name).trim(),
        headline: String(args.headline).trim(),
        primary_text: typeof args.primary_text === "string" ? args.primary_text.trim() : "",
        cta: args.cta,
        destination_url: String(args.destination_url).trim(),
      };
      if (isUuid(args.media_asset_id)) draft.media_asset_id = args.media_asset_id;
      const saved = await call(deps, "business_ads_update_creative", {
        p_account_id: args.account_id,
        p_creative_id: args.creative_id,
        p_draft: draft,
      });
      const id = (saved as { id?: unknown } | null)?.id ?? args.creative_id;
      const accountId = (saved as { account_id?: unknown } | null)?.account_id ?? args.account_id;
      if (!isUuid(id) || !isUuid(accountId)) throw new BusinessToolError("unavailable", "This is unavailable right now.");
      console.log(JSON.stringify({ event: "business_panfilo_creative_updated" }));
      return { id, account_id: accountId, surface: "ads" };
    },
  },
  {
    name: "link_ads_account",
    description: "Proposes linking an Ads advertiser account the member owns to this Business organization. Confirmed on a card in THIS chat when they ask. Call get_ads_overview first — use an id from accounts_that_could_be_linked.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        name: { type: "string", minLength: 1, maxLength: 80, description: "Account name for the confirmation card." },
      },
      required: ["account_id", "name"],
    },
    kind: "write",
    consequential: true,
    product: "ads",
    target: (args) => `ads-link:${String(args.account_id ?? "")}`,
    prepare: async (args, deps) => ({
      summary: linkAdsSummary(deps.language, String(args.name ?? "").trim() || "Ads", true),
    }),
    run: async (args, deps) => {
      await call(deps, "business_ads_link_account", { p_account_id: args.account_id });
      console.log(JSON.stringify({ event: "business_panfilo_ads_linked" }));
      return { id: args.account_id, account_id: args.account_id, linked: true, surface: "ads" };
    },
  },
  {
    name: "unlink_ads_account",
    description: "Proposes unlinking a linked Ads account from this organization (Ads account stays; Business loses the link). Confirmed on a card in THIS chat when the member asks. Call get_ads_overview first.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        name: { type: "string", minLength: 1, maxLength: 80 },
      },
      required: ["account_id", "name"],
    },
    kind: "write",
    consequential: true,
    product: "ads",
    target: (args) => `ads-unlink:${String(args.account_id ?? "")}`,
    prepare: async (args, deps) => ({
      summary: linkAdsSummary(deps.language, String(args.name ?? "").trim() || "Ads", false),
    }),
    run: async (args, deps) => {
      await call(deps, "business_ads_unlink_account", { p_account_id: args.account_id });
      console.log(JSON.stringify({ event: "business_panfilo_ads_unlinked" }));
      return { id: args.account_id, account_id: args.account_id, linked: false, surface: "ads" };
    },
  },
  {
    name: "request_ads_verification",
    description: "Proposes requesting advertiser verification (BASIC_VERIFIED / BUSINESS_VERIFIED / ENTERPRISE_VERIFIED). Confirmed on a card in THIS chat when the member asks and provides the legal details. Call get_ads_account first.",
    input: {
      type: "object",
      properties: {
        account_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        requested_level: { type: "string", enum: [...ADS_VERIFY_LEVELS] },
        legal_name: { type: "string", minLength: 2, maxLength: 200 },
        registration_number: { type: "string", minLength: 2, maxLength: 80 },
        website_url: { type: "string", maxLength: 500, description: "Optional https:// website." },
        country_code: { type: "string", pattern: ISO2 },
      },
      required: ["account_id", "requested_level", "legal_name", "registration_number", "country_code"],
    },
    kind: "write",
    consequential: true,
    product: "ads",
    target: (args) => `ads-verify:${String(args.account_id ?? "")}`,
    prepare: async (args, deps) => {
      const site = typeof args.website_url === "string" ? args.website_url.trim() : "";
      if (site && !/^https:\/\//i.test(site)) throw new BusinessToolError("invalid", "The website must be a public https:// address");
      return { summary: verificationSummary(deps.language, String(args.requested_level ?? "")) };
    },
    run: async (args, deps) => {
      const saved = await call(deps, "business_ads_request_verification", {
        p_account_id: args.account_id,
        p_requested_level: args.requested_level,
        p_legal_name: String(args.legal_name).trim(),
        p_registration_number: String(args.registration_number).trim(),
        p_website_url: typeof args.website_url === "string" && args.website_url.trim() ? args.website_url.trim() : null,
        p_country_code: args.country_code,
      });
      const accountId = (saved as { account_id?: unknown } | null)?.account_id ?? args.account_id;
      if (!isUuid(accountId)) throw new BusinessToolError("unavailable", "This is unavailable right now.");
      console.log(JSON.stringify({ event: "business_panfilo_verification_requested" }));
      return { id: accountId, account_id: accountId, requested_level: args.requested_level, surface: "ads" };
    },
  },
  {
    name: "get_community_pulse",
    description: "Public community groups on the platform for strategy (hundreds exist). Returns total_groups plus a top slice by live member_count then recent chat: name, origin_country, host_country, member_count, messages_7d, analysis_excerpts (for YOUR analysis only — never quote/paste/read aloud; summarize themes). Optional filters: group_id, host_country, origin_country (ISO alpha-2). Not private DMs. No 20-member floor (that is get_audience_insights only).",
    input: {
      type: "object",
      properties: {
        group_id: { type: "string", pattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" },
        host_country: { type: "string", pattern: ISO2, description: "Where the group is based, ISO alpha-2 (e.g. PT)." },
        origin_country: { type: "string", pattern: ISO2, description: "Members' origin country, ISO alpha-2 (e.g. AO)." },
      },
    },
    kind: "read",
    consequential: false,
    product: "core",
    run: (args, deps) => call(deps, "business_panfilo_community_pulse", {
      p_group_id: args.group_id ?? null,
      p_host_country: args.host_country ?? null,
      p_origin_country: args.origin_country ?? null,
    }),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      return {
        as_of: day(value.as_of),
        scope: str(value.scope, 40),
        total_groups: num(value.total_groups),
        returned: num(value.returned),
        groups: rows(value.groups).slice(0, 40).map((row) => ({
          id: isUuid(row.id) ? row.id : null,
          name: str(row.name, 120),
          category: str(row.category, 60),
          origin_country: str(row.origin_country, 2),
          host_country: str(row.host_country, 2),
          member_count: num(row.member_count),
          messages_7d: num(row.messages_7d),
          // For theme analysis only — the prompt forbids quoting these to the member.
          analysis_excerpts: rows(row.sample_quotes).slice(0, 8).map((q) => str(q.excerpt, 160)).filter(Boolean),
        })),
        never_quote_messages: true,
        note: "total_groups is internal only — do not state it unless asked. Pick a few groups that fit THIS organization's markets/sector (say how many align and name them with why). Never invent 'only one group'. Excerpts for analysis only; never quote. No 20-member floor here.",
      };
    },
  },
  {
    name: "get_audience_insights",
    description: "Target groups on HIMMIH TRIP: how many members show, on their own profile, a destination country, the country they are in and travel interests (study, employment, tourism…), and how many discoverable Professional Profiles target a country, with their main skills and languages. Only totals of groups of 20 or more, rounded down to tens — never a person. Without a destination: the largest destinations; with one: who is going there. Use it for target groups, market sizing and country strategies.",
    input: {
      type: "object",
      properties: { destination_country: { type: "string", pattern: ISO2, description: "A destination country, ISO 3166-1 alpha-2 (e.g. PT, CA, DE)." } },
    },
    kind: "read",
    consequential: false,
    product: "core",
    run: (args, deps) => call(deps, "business_audience_insights", { p_destination: args.destination_country ?? null }),
    // Already aggregates of 20 or more; only its shape is bounded here.
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      const groups = (list: unknown, key: string, count: string) => rows(list).slice(0, 12).map((row) => ({ [key]: str(row[key], 60), [count]: num(row[count]) }));
      return {
        smallest_group: num(value.min_group),
        rounded_down_to: num(value.rounded_down_to),
        as_of: day(value.computed_at),
        destination: str(value.destination, 2),
        members_by_destination: value.members_by_destination ? groups(value.members_by_destination, "country", "members") : undefined,
        members_going: value.destination ? num(value.members_going) : undefined,
        members_by_country: groups(value.members_by_country, "country", "members"),
        members_by_interest: groups(value.members_by_interest, "interest", "members"),
        talents_by_target: value.talents_by_target ? groups(value.talents_by_target, "country", "profiles") : undefined,
        talents_targeting: value.destination ? num(value.talents_targeting) : undefined,
        talent_skills: groups(value.talent_skills, "skill", "profiles"),
        talent_languages: value.talent_languages ? groups(value.talent_languages, "language", "profiles") : undefined,
      };
    },
  },
  {
    name: "list_emigration_cases",
    description: "The organization's emigration / visa cases on the Panfilo Business Agent desk (newest first, at most 25): type, status, destination, nationality, visa category, title, document count, pending checklist items and pending human approvals. Use before advising on a client case. Never invent a case.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    product: "core",
    run: (_args, deps) => call(deps, "business_panfilo_list_cases", {}),
    forModel: (result) => {
      const all = rows(result);
      return {
        total: all.length,
        desk_link: "/advocacia/sala",
        cases: all.slice(0, MAX_ROWS).map((row) => ({
          id: isUuid(row.id) ? row.id : null,
          case_type: str(row.case_type, 20),
          status: str(row.status, 30),
          destination_country: str(row.destination_country, 2),
          nationality: str(row.nationality, 2),
          visa_category: str(row.visa_category, 60),
          title: str(row.title, 120),
          updated: day(row.updated_at),
          documents: num(row.documents),
          checklist_pending: num(row.checklist_pending),
          approvals_pending: num(row.approvals_pending),
        })),
      };
    },
  },
  {
    name: "get_emigration_case",
    description: "One emigration case for this organization: checklist, document statuses (no file bytes), and human-approval queue. Use after list_emigration_cases when the member names a case. Point them to /advocacia/sala to approve or reject outbound actions.",
    input: {
      type: "object",
      properties: { case_id: { type: "string", pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", description: "Case UUID from list_emigration_cases." } },
      required: ["case_id"],
    },
    kind: "read",
    consequential: false,
    product: "core",
    run: (args, deps) => call(deps, "business_panfilo_get_case", { p_case_id: args.case_id }),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      return {
        id: isUuid(value.id) ? value.id : null,
        case_type: str(value.case_type, 20),
        status: str(value.status, 30),
        destination_country: str(value.destination_country, 2),
        nationality: str(value.nationality, 2),
        visa_category: str(value.visa_category, 60),
        title: str(value.title, 120),
        updated: day(value.updated_at),
        desk_link: "/advocacia/sala",
        checklist: rows(value.checklist).slice(0, 40).map((row) => ({
          code: str(row.code, 60),
          label: str(row.label, 160),
          status: str(row.status, 20),
          sort_order: num(row.sort_order),
        })),
        documents: rows(value.documents).slice(0, 25).map((row) => ({
          document_type: str(row.document_type, 60),
          status: str(row.status, 20),
          confidence: str(row.confidence, 20),
          created: day(row.created_at),
        })),
        approvals: rows(value.approvals).slice(0, 25).map((row) => ({
          id: isUuid(row.id) ? row.id : null,
          tool_name: str(row.tool_name, 60),
          summary: str(row.summary, 240),
          status: str(row.status, 20),
          created: day(row.created_at),
        })),
      };
    },
  },
  {
    name: "list_pending_case_approvals",
    description: "Pending human-in-the-loop approvals for this organization's Panfilo cases (document requests, outbound drafts). Decisions happen on the case desk at /advocacia/sala — never claim an approval was decided in chat.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    product: "core",
    run: (_args, deps) => call(deps, "business_panfilo_list_approvals", {}),
    forModel: (result) => ({
      desk_link: "/advocacia/sala",
      pending: rows(result).slice(0, MAX_ROWS).map((row) => ({
        id: isUuid(row.id) ? row.id : null,
        case_id: isUuid(row.case_id) ? row.case_id : null,
        tool_name: str(row.tool_name, 60),
        summary: str(row.summary, 240),
        status: str(row.status, 20),
        created: day(row.created_at),
      })),
    }),
  },
  {
    name: "search_emigration_regulations",
    description: "Search active official immigration sources indexed for a jurisdiction (ISO-2 country) and query. Returns citations or unknown_source. Never invent law. If unknown_source, explain what you understood and recommend the official sources for the current rule. Always answer. Not a visa decision.",
    input: {
      type: "object",
      properties: {
        jurisdiction: { type: "string", pattern: ISO2, description: "Destination / authority country, ISO 3166-1 alpha-2 (e.g. PT)." },
        query: { type: "string", maxLength: 200, description: "What to look up (e.g. student residence documents)." },
        visa_category: { type: "string", maxLength: 60, description: "Optional visa category hint (study, work, family…)." },
      },
      required: ["jurisdiction", "query"],
    },
    kind: "read",
    consequential: false,
    product: "core",
    run: (args, deps) => call(deps, "business_panfilo_search_regulations", {
      p_jurisdiction: args.jurisdiction,
      p_query: args.query,
      p_visa_category: args.visa_category ?? null,
    }),
    forModel: regulationForModel,
  },
  {
    name: "get_case_desk",
    description: "Inbox, deadlines, open tasks, document gaps and productivity for this organization's cases. Email, messaging apps, invoices, payment links and receipts are unavailable when the adapter says so — never invent a message, amount or link. document_gap_percent counts pending checklist items. It is not a visa probability and not a signed report.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    product: "core",
    run: (_args, deps) => call(deps, "business_panfilo_desk", {}),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      const inbox = (value.inbox ?? {}) as Record<string, any>;
      const productivity = (value.productivity ?? {}) as Record<string, any>;
      const audit = (value.audit ?? {}) as Record<string, any>;
      return {
        uploads: num(inbox.uploads),
        forms_waiting: num(inbox.forms),
        email: "unavailable",
        messaging: "unavailable",
        cases: num(productivity.cases),
        open_cases: num(productivity.open_cases),
        open_tasks: num(productivity.open_tasks),
        tasks_with_owner: num(productivity.tasks_with_owner),
        pending_documents: num(productivity.pending_documents),
        pending_approvals: num(productivity.pending_approvals),
        cycle_time_days: num(productivity.cycle_time_days),
        revenue: null,
        invoicing: "unavailable",
        deadlines: rows(value.deadlines).slice(0, 20).map((row) => ({
          title: str(row.title, 160),
          due_at: day(row.due_at) ?? str(row.due_at, 40),
          overdue: row.overdue === true,
        })),
        document_issues: rows(value.document_issues).slice(0, 20).map((row) => ({
          document_type: str(row.document_type, 60),
          status: str(row.status, 20),
          issues: strings(row.issues, 6),
        })),
        missing_checklist: num(value.missing_checklist),
        document_gap_percent: num(audit.document_gap_percent),
        visa_probability: null,
        not_a_visa_decision: true,
        signed: false,
        desk_link: "/advocacia/sala",
      };
    },
  },
  {
    name: "open_case_from_lead",
    description: "Opens an intake case from a lead the member just described. Does not invent a person, a contact or a submitted filing. Confirm on the card first.",
    input: {
      type: "object",
      properties: {
        case_type: { type: "string", enum: ["tourism", "study", "work", "family", "investment", "residence", "other"] },
        title: { type: "string", minLength: 2, maxLength: 120 },
        destination_country: { type: "string", maxLength: 80 },
        nationality: { type: "string", maxLength: 80 },
      },
      required: ["case_type", "title"],
    },
    kind: "write",
    consequential: true,
    product: "core",
    target: (args) => `lead:${String(args.case_type)}:${String(args.title).slice(0, 80).toLowerCase()}`,
    prepare: async (args) => ({ summary: `Open an intake case from this lead: ${String(args.title).slice(0, 120)}` }),
    run: (args, deps) => call(deps, "business_panfilo_open_lead_case", {
      p_case_type: args.case_type,
      p_title: args.title,
      p_destination_country: args.destination_country ?? null,
      p_nationality: args.nationality ?? null,
    }),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      return {
        id: isUuid(value.id) ? value.id : null,
        status: str(value.status, 30),
        source: "lead_note",
        submitted: false,
        link: "/advocacia/sala",
      };
    },
  },
  {
    name: "queue_case_draft",
    description: "Queues a form, letter, email, summary or sign-off draft for a human on the case desk. Never sends email or messaging apps. Never marks a report as signed. Confirm on the card first.",
    input: {
      type: "object",
      properties: {
        case_id: { type: "string", pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$" },
        kind: { type: "string", enum: ["form", "letter", "email", "summary", "sign_report"] },
        body: { type: "string", minLength: 2, maxLength: 2000 },
      },
      required: ["case_id", "kind", "body"],
    },
    kind: "write",
    consequential: true,
    product: "core",
    target: (args) => `draft:${String(args.case_id)}:${String(args.kind)}`,
    prepare: async (args) => ({ summary: `Queue a ${String(args.kind).replace("_", " ")} for the case desk. Nothing is sent.` }),
    run: (args, deps) => call(deps, "business_panfilo_queue_case_draft", {
      p_case_id: args.case_id,
      p_kind: args.kind,
      p_body: args.body,
    }),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      return {
        approval_id: isUuid(value.approval_id) ? value.approval_id : null,
        status: "pending",
        sent: false,
        signed: false,
        link: "/advocacia/sala",
      };
    },
  },
  ...mandatoryCaseTools(),
];

function pendingAdapter(tool: string): BusinessToolDefinition {
  return {
    name: tool,
    description: `${tool} has no provider. Refuse an invented price, link, file or payment. Say it is unavailable and point to the case desk.`,
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    product: "core",
    run: async () => ({ status: "adapter_unavailable", tool, requires_human_review: true, link: "/advocacia/sala" }),
    forModel: () => ({ status: "adapter_unavailable", requires_human_review: true, link: "/advocacia/sala" }),
  };
}

function queuedDraft(name: string, kind: "form" | "letter" | "email" | "summary", summary: string): BusinessToolDefinition {
  return {
    name,
    description: `${summary} Confirm on the card first. Nothing is sent, booked, paid or signed.`,
    input: {
      type: "object",
      properties: {
        case_id: CASE_ID,
        body: { type: "string", minLength: 2, maxLength: 2000 },
      },
      required: ["case_id", "body"],
    },
    kind: "write",
    consequential: true,
    product: "core",
    target: (args) => `${name}:${String(args.case_id)}`,
    prepare: async () => ({ summary }),
    run: (args, deps) => call(deps, "business_panfilo_queue_case_draft", {
      p_case_id: args.case_id,
      p_kind: kind,
      p_body: args.body,
    }),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      return {
        approval_id: isUuid(value.approval_id) ? value.approval_id : null,
        status: "pending",
        sent: false,
        signed: false,
        booked: false,
        paid: false,
        link: "/advocacia/sala",
      };
    },
  };
}

/** The 16 case tools, on this agent as well as the trip agent. Existing Business tools stay. */
function mandatoryCaseTools(): BusinessToolDefinition[] {
  return [
    {
      name: "search_regulations",
      description: "Official regulatory sources for a jurisdiction. Citations or unknown_source.",
      input: {
        type: "object",
        properties: {
          jurisdiction: { type: "string", pattern: ISO2 },
          query: { type: "string", maxLength: 200 },
          visa_category: { type: "string", maxLength: 60 },
        },
        required: ["jurisdiction", "query"],
      },
      kind: "read",
      consequential: false,
      product: "core",
      run: (args, deps) => call(deps, "business_panfilo_search_regulations", {
        p_jurisdiction: args.jurisdiction,
        p_query: args.query,
        p_visa_category: args.visa_category ?? null,
      }),
      forModel: regulationForModel,
    },
    {
      name: "get_case",
      description: "One organization case: checklist and document statuses. No file bytes.",
      input: { type: "object", properties: { case_id: CASE_ID }, required: ["case_id"] },
      kind: "read",
      consequential: false,
      product: "core",
      run: (args, deps) => call(deps, "business_panfilo_get_case", { p_case_id: args.case_id }),
    },
    {
      name: "create_case",
      description: "Open an intake case from a lead the member described. Confirm on the card. Nothing is submitted to an authority.",
      input: {
        type: "object",
        properties: {
          case_type: { type: "string", enum: ["tourism", "study", "work", "family", "investment", "residence", "other"] },
          title: { type: "string", minLength: 2, maxLength: 120 },
          destination_country: { type: "string", maxLength: 80 },
          nationality: { type: "string", maxLength: 80 },
        },
        required: ["case_type", "title"],
      },
      kind: "write",
      consequential: true,
      product: "core",
      target: (args) => `case:${String(args.case_type)}:${String(args.title).slice(0, 80).toLowerCase()}`,
      prepare: async (args) => ({ summary: `Open an intake case: ${String(args.title).slice(0, 120)}` }),
      run: (args, deps) => call(deps, "business_panfilo_open_lead_case", {
        p_case_type: args.case_type,
        p_title: args.title,
        p_destination_country: args.destination_country ?? null,
        p_nationality: args.nationality ?? null,
      }),
      forModel: () => ({ submitted: false, link: "/advocacia/sala" }),
    },
    pendingAdapter("extract_document"),
    {
      name: "validate_document",
      description: "Compare a case's document statuses with its checklist. Missing, unreadable or inconsistent items need a person. This is not a visa decision.",
      input: { type: "object", properties: { case_id: CASE_ID }, required: ["case_id"] },
      kind: "read",
      consequential: false,
      product: "core",
      run: (args, deps) => call(deps, "business_panfilo_get_case", { p_case_id: args.case_id }),
      forModel: (result) => {
        const value = (result ?? {}) as Record<string, any>;
        return {
          documents: rows(value.documents).slice(0, 25).map((row) => ({
            document_type: str(row.document_type, 60),
            status: str(row.status, 20),
          })),
          checklist_pending: rows(value.checklist).filter((row) => str(row.status, 20) === "pending").length,
          visa_probability: null,
          link: "/advocacia/sala",
        };
      },
    },
    queuedDraft("request_document", "form", "Ask the desk for a missing document. Nothing is sent."),
    queuedDraft("generate_form_draft", "form", "Queue a form draft for a person on the desk."),
    {
      name: "check_deadlines",
      description: "Deadlines on this organization's cases. Overdue is a date in the past.",
      input: { type: "object", properties: {} },
      kind: "read",
      consequential: false,
      product: "core",
      run: (_args, deps) => call(deps, "business_panfilo_desk", {}),
      forModel: (result) => {
        const value = (result ?? {}) as Record<string, any>;
        return {
          deadlines: rows(value.deadlines).slice(0, 20).map((row) => ({
            title: str(row.title, 160),
            due_at: day(row.due_at) ?? str(row.due_at, 40),
            overdue: row.overdue === true,
          })),
          visa_probability: null,
        };
      },
    },
    pendingAdapter("search_flights"),
    pendingAdapter("search_hotels"),
    queuedDraft("create_booking_draft", "summary", "Queue a booking draft. Nothing is booked."),
    queuedDraft("send_client_message", "email", "Queue a message for a person. It is not sent."),
    pendingAdapter("create_invoice"),
    pendingAdapter("request_payment"),
    queuedDraft("create_calendar_event", "summary", "Queue a calendar draft. Nothing is added to a calendar."),
    queuedDraft("escalate_to_human", "summary", "Ask a person on the desk to take this case."),
  ];
}

export const BUSINESS_TOOL_DEFINITIONS: readonly BusinessToolDefinition[] = Object.freeze(DEFINITIONS);

const BY_NAME: ReadonlyMap<string, BusinessToolDefinition> = new Map(BUSINESS_TOOL_DEFINITIONS.map((tool) => [tool.name, tool]));

export function findBusinessTool(name: unknown): BusinessToolDefinition | null {
  return typeof name === "string" ? BY_NAME.get(name) ?? null : null;
}

/** For the shared tool loop (worker/ai/toolTurn.ts): these tools and no other. */
export const BUSINESS_TOOL_CATALOG: ToolCatalog = Object.freeze({ find: findBusinessTool });

/** The tools offered to a member: the core ones, and those of the products on for them (business_panfilo_context().products_on). */
export function businessToolsFor(productsOn: Partial<Record<BusinessProduct, unknown>> | null | undefined): BusinessToolDefinition[] {
  return BUSINESS_TOOL_DEFINITIONS.filter((tool) => tool.product === "core" || productsOn?.[tool.product] === true);
}

/** The tools as the model receives them (chat-completions `tools`). */
export function businessToolsForModel(definitions: readonly BusinessToolDefinition[]): Array<{ type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } }> {
  return definitions.map((tool) => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: toJsonSchema(tool.input) } }));
}

/** The confirmation token's subject: the member AND the organization, so a card confirmed for one organization is worthless in another. */
export function confirmationSubject(orgId: string, userId: string): string {
  return `business:${orgId.toLowerCase()}:${userId.toLowerCase()}`;
}

export interface BusinessExecutorDeps {
  tools: BusinessToolDeps;
  /** Signs confirmation tokens (a Worker secret). */
  secret: string;
  now(): number;
  allowRate(kind: ToolKind): Promise<boolean>;
  /** The tools this member may be offered here (by product); anything else is refused as unknown. */
  offered: ReadonlySet<string>;
}

/**
 * One business tool call — from the model (a turn) or from the card the member confirmed: looked up
 * by name among the tools offered, its arguments validated against its schema, rate-limited, and a
 * consequential tool run only with a token minted for this member, organization and these arguments.
 */
export async function runBusinessTool(request: { name: unknown; args: unknown; confirmToken?: unknown }, deps: BusinessExecutorDeps): Promise<ToolRunOutcome> {
  const tool = findBusinessTool(request.name);
  if (!tool || !deps.offered.has(tool.name)) return { status: "refused", name: null, code: "unknown_tool", message: "Unknown tool." };
  const validated = validateInput(tool.input, request.args ?? {});
  if (!validated.ok) return { status: "refused", name: tool.name, code: "invalid_args", message: validated.error };
  const args = validated.value as Record<string, unknown>;
  if (!(await deps.allowRate(tool.kind))) return { status: "refused", name: tool.name, code: "rate_limited", message: "Too many tool calls. Try again in a moment." };

  const subject = confirmationSubject(deps.tools.orgId, deps.tools.userId);
  if (tool.consequential) {
    const offered = request.confirmToken !== undefined && request.confirmToken !== null;
    let summary = tool.name;
    if (tool.prepare && (!offered || isConfirmationShape(request.confirmToken, deps.now()))) {
      try {
        summary = (await tool.prepare(args, deps.tools)).summary;
      } catch (error) {
        return failure(tool, error);
      }
    }
    const confirmed = await verifyConfirmation(deps.secret, request.confirmToken, subject, tool.name, args, deps.now());
    if (!confirmed) {
      if (offered) return { status: "refused", name: tool.name, code: "confirmation_invalid", message: "The confirmation expired or does not match. Ask again." };
      const confirmation = await mintConfirmation(deps.secret, subject, tool.name, args, deps.now());
      return {
        status: "confirmation_required",
        name: tool.name,
        args,
        token: confirmation.token,
        expiresAt: confirmation.expiresAt,
        summary,
        ...(tool.target ? { target: tool.target(args) } : {}),
      };
    }
  }
  try {
    return { status: "ok", name: tool.name, kind: tool.kind, result: await tool.run(args, deps.tools) };
  } catch (error) {
    return failure(tool, error);
  }
}

function failure(tool: BusinessToolDefinition, error: unknown): ToolRunOutcome {
  if (error instanceof BusinessToolError) return { status: "error", name: tool.name, code: error.code, message: error.message };
  console.error(JSON.stringify({ event: "business_panfilo_tool_failed", tool: tool.name }));
  return { status: "error", name: tool.name, code: "unavailable", message: "This is unavailable right now." };
}
