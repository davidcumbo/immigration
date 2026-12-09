/**
 * Panfilo.ai tools for the member's Professional Profile ("Perfil Profissional" / structured CV).
 * Reads and writes go through talent_profile_* RPCs as the member — the same form the editor
 * at /jobs/profile uses. Writes are consequential: a confirmation card lists what would change
 * (a table of section / field / value) before anything is saved.
 */
import { cleanItemText } from "../../../src/lib/panfiloPlatform";
import { listCvTypesForModel, suggestCvTypeForJob, type JobHint } from "../../../src/talentProfile/cvTypesForAi";
import { ACCENTS, LANGUAGE_LEVELS, LIST_SECTIONS, PHOTO_SHAPES, PROFILE_VISIBILITY, REMOTE_OPTIONS, TEMPLATE_IDS, type ListSection } from "../../../src/talentProfile/model";
import type { RpcResult } from "../../supabaseRpc";
import type { ToolConfirmation, ToolDefinition, ToolDeps } from "./registry";
import { ToolError } from "./toolError";

const PROFILE_LINK = "/jobs/profile";
const CHANGE_ROWS_MAX = 40;
const VALUE_MAX = 160;

function say(language: string, pt: string, en: string): string {
  return language === "pt" ? pt : en;
}

function requireOk(result: RpcResult, language: string): void {
  if (result.ok) return;
  const msg = typeof result.data?.message === "string" ? result.data.message : "";
  const code = String(result.data?.code ?? "");
  if (code === "40001") {
    throw new ToolError("invalid", say(language, "O perfil mudou noutro sítio; abra /jobs/profile e tente de novo.", "The profile changed elsewhere; open /jobs/profile and try again."));
  }
  if (code === "P0002") throw new ToolError("not_found", say(language, "Perfil não encontrado.", "Profile not found."));
  if (["22023", "22001", "23514", "22P02", "54000"].includes(code)) {
    throw new ToolError("invalid", msg.slice(0, 280) || say(language, "Informação inválida.", "Invalid information."));
  }
  if (code === "42501") {
    throw new ToolError("unavailable", say(language, "O Perfil Profissional não está disponível de momento.", "The Professional Profile is not available right now."));
  }
  throw new ToolError("unavailable", say(language, "Indisponível de momento.", "Unavailable right now."));
}

function clip(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text ? text.slice(0, max) : null;
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function stable(value: unknown): string {
  return JSON.stringify(value ?? null);
}

function shortValue(value: unknown): string {
  if (value == null) return "—";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return "—";
    return text.length > VALUE_MAX ? `${text.slice(0, VALUE_MAX - 1)}…` : text;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "—";
    const labels = value.map((entry) => {
      const row = asObject(entry);
      if (!row) return String(entry).slice(0, 40);
      return clip(row.job_title ?? row.qualification ?? row.name ?? row.language ?? row.label ?? row.company, 60) ?? "…";
    });
    const joined = labels.filter(Boolean).join("; ");
    return joined.length > VALUE_MAX ? `${joined.slice(0, VALUE_MAX - 1)}…` : joined;
  }
  return String(value).slice(0, VALUE_MAX);
}

type ChangeRow = { section: string; field: string; value: string };

function pushChange(rows: ChangeRow[], section: string, field: string, before: unknown, after: unknown): void {
  if (stable(before) === stable(after) || rows.length >= CHANGE_ROWS_MAX) return;
  rows.push({ section, field, value: shortValue(after) });
}

const HEADER_KEYS = [
  "full_name", "headline", "summary", "city", "country_code", "photo_source",
  "target_country_codes", "open_to_relocation", "remote_availability", "needs_visa_sponsorship",
  "work_authorization_country_codes", "availability_date", "driving_license",
  "visibility", "discoverable", "template_id", "accent", "photo_shape",
  "linkedin_url", "portfolio_url", "status",
] as const;

const HEADER_LABEL: Record<string, { pt: string; en: string }> = {
  full_name: { pt: "Nome", en: "Name" },
  headline: { pt: "Título", en: "Headline" },
  summary: { pt: "Resumo", en: "Summary" },
  city: { pt: "Cidade", en: "City" },
  country_code: { pt: "País", en: "Country" },
  photo_source: { pt: "Foto", en: "Photo" },
  target_country_codes: { pt: "Países-alvo", en: "Target countries" },
  open_to_relocation: { pt: "Aberto a mudar", en: "Open to relocation" },
  remote_availability: { pt: "Remoto", en: "Remote" },
  needs_visa_sponsorship: { pt: "Precisa de visto", en: "Needs visa sponsorship" },
  work_authorization_country_codes: { pt: "Autorização de trabalho", en: "Work authorization" },
  availability_date: { pt: "Disponível a partir de", en: "Available from" },
  driving_license: { pt: "Carta de condução", en: "Driving licence" },
  visibility: { pt: "Visibilidade", en: "Visibility" },
  discoverable: { pt: "Visível em Talentos", en: "Discoverable in Talents" },
  template_id: { pt: "Estilo", en: "Style" },
  accent: { pt: "Cor", en: "Colour" },
  photo_shape: { pt: "Forma da foto", en: "Photo shape" },
  linkedin_url: { pt: "Perfil profissional (URL)", en: "Professional profile (URL)" },
  portfolio_url: { pt: "Portfólio", en: "Portfolio" },
  status: { pt: "Estado", en: "Status" },
};

const SECTION_LABEL: Record<ListSection, { pt: string; en: string }> = {
  experiences: { pt: "Experiência", en: "Experience" },
  education: { pt: "Formação", en: "Education" },
  certificates: { pt: "Certificados", en: "Certificates" },
  skills: { pt: "Competências", en: "Skills" },
  languages: { pt: "Idiomas", en: "Languages" },
  characteristics: { pt: "Características", en: "Traits" },
  interests: { pt: "Interesses", en: "Interests" },
  references: { pt: "Referências", en: "References" },
};

function labelOf(map: { pt: string; en: string }, language: string): string {
  return language === "pt" ? map.pt : map.en;
}

/** Header fields the model may set — contacts stay member-typed (never invented by the model). */
function sanitizeHeader(raw: Record<string, unknown>, current: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...current };
  const text = (key: string, max: number) => {
    if (!(key in raw)) return;
    const value = clip(raw[key], max);
    next[key] = value;
  };
  text("full_name", 120);
  text("headline", 100);
  text("summary", 2000);
  text("city", 120);
  text("country_code", 2);
  text("driving_license", 40);
  text("availability_date", 10);
  text("linkedin_url", 300);
  text("portfolio_url", 300);

  if (typeof raw.photo_source === "string" && ["none", "himmih", "upload"].includes(raw.photo_source)) {
    next.photo_source = raw.photo_source;
    if (raw.photo_source !== "upload") next.photo_url = null;
  }
  if (typeof raw.open_to_relocation === "boolean") next.open_to_relocation = raw.open_to_relocation;
  if (typeof raw.needs_visa_sponsorship === "boolean") next.needs_visa_sponsorship = raw.needs_visa_sponsorship;
  if (typeof raw.discoverable === "boolean") next.discoverable = raw.discoverable;
  if (typeof raw.remote_availability === "string" && (REMOTE_OPTIONS as readonly string[]).includes(raw.remote_availability)) {
    next.remote_availability = raw.remote_availability;
  }
  if (typeof raw.visibility === "string" && (PROFILE_VISIBILITY as readonly string[]).includes(raw.visibility)) {
    next.visibility = raw.visibility;
  }
  if (typeof raw.status === "string" && ["draft", "active", "hidden"].includes(raw.status)) next.status = raw.status;
  if (typeof raw.template_id === "string" && (TEMPLATE_IDS as readonly string[]).includes(raw.template_id)) {
    next.template_id = raw.template_id;
  }
  if (typeof raw.accent === "string" && (ACCENTS as readonly string[]).includes(raw.accent)) next.accent = raw.accent;
  if (typeof raw.photo_shape === "string" && (PHOTO_SHAPES as readonly string[]).includes(raw.photo_shape)) {
    next.photo_shape = raw.photo_shape;
  }
  if (Array.isArray(raw.target_country_codes)) {
    next.target_country_codes = raw.target_country_codes
      .map((code) => clip(code, 2)?.toUpperCase())
      .filter((code): code is string => Boolean(code && /^[A-Z]{2}$/.test(code)))
      .slice(0, 20);
  }
  if (Array.isArray(raw.work_authorization_country_codes)) {
    next.work_authorization_country_codes = raw.work_authorization_country_codes
      .map((code) => clip(code, 2)?.toUpperCase())
      .filter((code): code is string => Boolean(code && /^[A-Z]{2}$/.test(code)))
      .slice(0, 20);
  }
  // Contacts and references visibility: keep current — the member sets those in the editor.
  for (const key of ["phone", "professional_email", "address", "phone_visibility", "email_visibility", "address_visibility", "references_visibility", "references_on_request", "photo_url", "hidden_sections"] as const) {
    if (key in current) next[key] = current[key];
  }
  return next;
}

function sanitizeExperiences(raw: unknown): unknown[] {
  return asList(raw).slice(0, 30).map((entry) => {
    const row = asObject(entry) ?? {};
    return {
      job_title: clip(row.job_title, 120),
      company: clip(row.company, 120),
      city: clip(row.city, 120),
      country_code: clip(row.country_code, 2)?.toUpperCase() ?? null,
      start_month: Number.isInteger(row.start_month) ? row.start_month : null,
      start_year: Number.isInteger(row.start_year) ? row.start_year : null,
      end_month: Number.isInteger(row.end_month) ? row.end_month : null,
      end_year: Number.isInteger(row.end_year) ? row.end_year : null,
      is_current: row.is_current === true,
      description: clip(row.description, 2000),
      achievements: clip(row.achievements, 2000),
    };
  }).filter((row) => row.job_title || row.company);
}

function sanitizeEducation(raw: unknown): unknown[] {
  return asList(raw).slice(0, 20).map((entry) => {
    const row = asObject(entry) ?? {};
    return {
      qualification: clip(row.qualification, 150),
      field_of_study: clip(row.field_of_study, 150),
      institution: clip(row.institution, 150),
      city: clip(row.city, 120),
      country_code: clip(row.country_code, 2)?.toUpperCase() ?? null,
      start_month: Number.isInteger(row.start_month) ? row.start_month : null,
      start_year: Number.isInteger(row.start_year) ? row.start_year : null,
      end_month: Number.isInteger(row.end_month) ? row.end_month : null,
      end_year: Number.isInteger(row.end_year) ? row.end_year : null,
      is_current: row.is_current === true,
      description: clip(row.description, 1500),
    };
  }).filter((row) => row.qualification || row.institution);
}

function sanitizeCertificates(raw: unknown): unknown[] {
  return asList(raw).slice(0, 30).map((entry) => {
    const row = asObject(entry) ?? {};
    return {
      name: clip(row.name, 150),
      issuer: clip(row.issuer, 150),
      issue_month: Number.isInteger(row.issue_month) ? row.issue_month : null,
      issue_year: Number.isInteger(row.issue_year) ? row.issue_year : null,
      expires_month: Number.isInteger(row.expires_month) ? row.expires_month : null,
      expires_year: Number.isInteger(row.expires_year) ? row.expires_year : null,
      credential_id: clip(row.credential_id, 100),
      credential_url: clip(row.credential_url, 500),
      description: clip(row.description, 1000),
    };
  }).filter((row) => row.name);
}

function sanitizeSkills(raw: unknown): unknown[] {
  return asList(raw).slice(0, 40).map((entry) => {
    const row = asObject(entry) ?? {};
    const level = typeof row.level === "number" && row.level >= 1 && row.level <= 5 ? Math.trunc(row.level) : null;
    return { name: clip(row.name, 60), level };
  }).filter((row) => row.name);
}

function sanitizeLanguages(raw: unknown): unknown[] {
  return asList(raw).slice(0, 15).map((entry) => {
    const row = asObject(entry) ?? {};
    const level = typeof row.level === "string" && (LANGUAGE_LEVELS as readonly string[]).includes(row.level) ? row.level : null;
    return { language: clip(row.language, 60), level };
  }).filter((row) => row.language);
}

function sanitizeTags(raw: unknown): unknown[] {
  return asList(raw).slice(0, 15).map((entry) => {
    const row = asObject(entry) ?? {};
    return { label: clip(row.label, 40) };
  }).filter((row) => row.label);
}

const SECTION_SANITIZERS: Record<ListSection, (raw: unknown) => unknown[]> = {
  experiences: sanitizeExperiences,
  education: sanitizeEducation,
  certificates: sanitizeCertificates,
  skills: sanitizeSkills,
  languages: sanitizeLanguages,
  characteristics: sanitizeTags,
  interests: sanitizeTags,
  // References hold third-party contacts — never invent via the model; keep current list only.
  references: () => [],
};

function readOnlyHeader(profile: Record<string, unknown>): Record<string, unknown> {
  const header: Record<string, unknown> = {};
  for (const key of Object.keys(profile)) {
    if ((LIST_SECTIONS as readonly string[]).includes(key)) continue;
    if (key === "id" || key === "version" || key === "updated_at" || key === "photo" || key === "member_id") continue;
    header[key] = profile[key];
  }
  return header;
}

function buildChanges(language: string, beforeHeader: Record<string, unknown>, afterHeader: Record<string, unknown>, beforeSections: Partial<Record<ListSection, unknown[]>>, afterSections: Partial<Record<ListSection, unknown[]>>): ChangeRow[] {
  const rows: ChangeRow[] = [];
  const personal = say(language, "Pessoal", "Personal");
  for (const key of HEADER_KEYS) {
    const label = HEADER_LABEL[key];
    if (!label) continue;
    pushChange(rows, personal, labelOf(label, language), beforeHeader[key], afterHeader[key]);
  }
  for (const section of LIST_SECTIONS) {
    if (!(section in afterSections)) continue;
    if (section === "references") continue;
    pushChange(
      rows,
      labelOf(SECTION_LABEL[section], language),
      say(language, "Substituir lista", "Replace list"),
      beforeSections[section] ?? [],
      afterSections[section] ?? [],
    );
  }
  return rows;
}

async function loadMine(deps: ToolDeps): Promise<Record<string, unknown> | null> {
  const result = await deps.rpc("talent_profile_get_mine", {});
  requireOk(result, deps.language);
  const data = asObject(result.data);
  return data;
}

/** What the model may read of references — names/roles only, never third-party contacts. */
function referencesForModel(raw: unknown): unknown[] {
  return asList(raw).slice(0, 5).map((entry) => {
    const row = asObject(entry) ?? {};
    return {
      name: clip(row.name, 120),
      position: clip(row.position, 120),
      company: clip(row.company, 120),
    };
  }).filter((row) => row.name);
}

function profileForModel(profile: Record<string, unknown> | null): Record<string, unknown> {
  if (!profile || profile.exists === false) {
    return {
      exists: false,
      link: PROFILE_LINK,
      note: "No Professional Profile yet. Prefill from get_user_profile, call list_cv_types or suggest_cv_type (with a job when known), ask what is missing, then save_talent_profile.",
    };
  }
  const {
    phone: _phone,
    professional_email: _email,
    address: _address,
    references,
    ...rest
  } = profile;
  return {
    exists: true,
    link: PROFILE_LINK,
    ...rest,
    references: referencesForModel(references),
    note: "Contacts (phone, email, address) are set by the member in the editor — do not invent them. Suggest a CV approach + visual style (list_cv_types / suggest_cv_type) before saving template_id. After they confirm a save, you may link /jobs/profile so they can view or print.",
  };
}

/** new_cv (default): fields/lists you send fully replace the previous ones. update: patch only. */
function saveMode(args: Record<string, unknown>): "new_cv" | "update" {
  return args.mode === "update" ? "update" : "new_cv";
}

async function prepareSave(args: Record<string, unknown>, deps: ToolDeps): Promise<ToolConfirmation> {
  const current = await loadMine(deps);
  const mode = saveMode(args);
  const currentHeader = current ? readOnlyHeader(current) : {
    status: "active",
    visibility: "recruiters",
    discoverable: true,
    photo_source: "himmih",
    phone_visibility: "hidden",
    email_visibility: "hidden",
    address_visibility: "hidden",
    references_visibility: "hidden",
    target_country_codes: [],
    work_authorization_country_codes: [],
    references_on_request: false,
    template_id: "classic_sidebar",
    accent: "blue",
    photo_shape: "circle",
    hidden_sections: ["interests"],
  };
  if (!current && currentHeader.photo_source === "himmih") {
    // Creating: prefer the HIMMIH avatar when the social profile has one (same as manual prefill).
    currentHeader.photo_source = "himmih";
  }

  const proposedHeader = asObject(args.profile) ?? args;
  const header = sanitizeHeader(proposedHeader, currentHeader);

  const beforeSections: Partial<Record<ListSection, unknown[]>> = {};
  const afterSections: Partial<Record<ListSection, unknown[]>> = {};
  const sectionsArg = asObject(args.sections) ?? {};
  for (const section of LIST_SECTIONS) {
    beforeSections[section] = asList(current?.[section]);
    if (section === "references") continue;
    // new_cv / update: a section present in the proposal fully replaces that list (DB deletes then inserts).
    // Empty array clears the section — old different items do not accumulate.
    if (section in sectionsArg || section in proposedHeader) {
      const raw = section in sectionsArg ? sectionsArg[section] : proposedHeader[section];
      afterSections[section] = SECTION_SANITIZERS[section](raw);
    }
  }

  const changes = buildChanges(deps.language, currentHeader, header, beforeSections, afterSections);
  if (changes.length === 0) {
    // Tell the model to ask a gap question — never invent a “missing confirmation card” apology
    // (live FR failure 2026-12-09 after an empty save on «Je veux créer mon CV»).
    throw new ToolError(
      "invalid",
      say(
        deps.language,
        "Não há alterações para guardar. Faz UMA pergunta concreta ao membro sobre o que falta no CV; NÃO digas que faltou o cartão de confirmação.",
        "There are no changes to save. Ask the member ONE concrete question about what is still missing on the CV; do NOT apologize about a missing confirmation card.",
      ),
    );
  }

  const n = changes.length;
  const summary = !current
    ? say(deps.language, `Criar o Perfil Profissional (${n} campo${n === 1 ? "" : "s"})`, `Create the Professional Profile (${n} field${n === 1 ? "" : "s"})`)
    : mode === "new_cv"
      ? say(deps.language, `Novo CV — substitui o conteúdo diferente (${n} alteração${n === 1 ? "" : "ões"})`, `New CV — replaces differing content (${n} change${n === 1 ? "" : "s"})`)
      : say(deps.language, `Atualizar o Perfil Profissional (${n} alteração${n === 1 ? "" : "ões"})`, `Update the Professional Profile (${n} change${n === 1 ? "" : "s"})`);

  // Args must pass the tool input schema on confirm (executor validates again). Display rows live in `changes`.
  const wiredSections = sectionsForWire(afterSections);
  return {
    summary,
    args: {
      mode,
      profile: headerForWire(header),
      ...(Object.keys(wiredSections).length > 0 ? { sections: wiredSections } : {}),
      changes: changes.map((row) => ({
        section: cleanItemText(row.section, 40),
        field: cleanItemText(row.field, 60),
        value: cleanItemText(row.value, VALUE_MAX),
      })),
    },
  };
}

/** Drop null/undefined so confirm validation (which skips nulls) keeps the same object the token signed. */
function omitNulls(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value !== undefined && value !== null) out[key] = value;
  }
  return out;
}

/** Only schema-declared header keys, omitting nulls (confirm validation drops nulls — keep the token stable). */
function headerForWire(header: Record<string, unknown>): Record<string, unknown> {
  const keys = [
    "full_name", "headline", "summary", "city", "country_code", "photo_source", "photo_url",
    "phone", "professional_email", "address", "phone_visibility", "email_visibility", "address_visibility",
    "target_country_codes", "open_to_relocation", "remote_availability", "needs_visa_sponsorship",
    "work_authorization_country_codes", "availability_date", "driving_license",
    "visibility", "discoverable", "template_id", "accent", "photo_shape",
    "linkedin_url", "portfolio_url", "status", "references_on_request", "references_visibility", "hidden_sections",
  ] as const;
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (header[key] !== undefined && header[key] !== null) out[key] = header[key];
  }
  return out;
}

function sectionsForWire(sections: Partial<Record<ListSection, unknown[]>>): Partial<Record<ListSection, unknown[]>> {
  const out: Partial<Record<ListSection, unknown[]>> = {};
  for (const [key, list] of Object.entries(sections) as Array<[ListSection, unknown[]]>) {
    out[key] = list.map((entry) => {
      const row = asObject(entry);
      return row ? omitNulls(row) : entry;
    });
  }
  return out;
}

const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JOB_DESCRIPTION_MAX = 2500;

function openJobForModel(row: Record<string, unknown> | null): Record<string, unknown> {
  if (!row) return { exists: false };
  const organization = asObject(row.organization);
  const languages = asList(row.required_languages).map((entry) => {
    const lang = asObject(entry);
    if (!lang) return null;
    return {
      language: clip(lang.language, 60),
      level: clip(lang.level, 40),
    };
  }).filter(Boolean);
  const skills = asList(row.skills)
    .map((entry) => (typeof entry === "string" ? entry.trim().slice(0, 80) : null))
    .filter((entry): entry is string => Boolean(entry))
    .slice(0, 40);
  const originCountries = asList(row.origin_country_codes)
    .map((entry) => (typeof entry === "string" ? entry.trim().toUpperCase().slice(0, 2) : null))
    .filter((entry): entry is string => typeof entry === "string" && entry.length === 2)
    .slice(0, 30);
  return {
    exists: true,
    id: typeof row.id === "string" ? row.id : null,
    title: clip(row.title, 160),
    employment_type: clip(row.employment_type, 40),
    workplace: clip(row.workplace, 40),
    country_code: clip(row.country_code, 2),
    city: clip(row.city, 120),
    visa_sponsorship: row.visa_sponsorship === true,
    relocation_support: row.relocation_support === true,
    accepts_foreign_candidates: row.accepts_foreign_candidates === true ? true : row.accepts_foreign_candidates === false ? false : null,
    origin_country_codes: originCountries,
    min_experience_years: typeof row.min_experience_years === "number" ? row.min_experience_years : null,
    min_education: clip(row.min_education, 80),
    required_languages: languages,
    skills,
    description: clip(row.description, JOB_DESCRIPTION_MAX),
    organization: organization ? {
      name: clip(organization.name, 120),
      verified: organization.verified === true,
    } : null,
    link: typeof row.id === "string" ? `/jobs/${row.id}` : null,
    note: "Cross these requirements with get_talent_profile and get_user_profile. Call suggest_cv_type with this job_id (or pass the job fields) and propose an approach + visual style to the member. Ask only for specifics still missing, then save_talent_profile tailored to this job.",
  };
}

export const TALENT_PROFILE_TOOLS = Object.freeze([
  {
    name: "get_talent_profile",
    description: "The member's HIMMIH Talent Professional Profile (structured CV): headline, summary, experience, education, skills, languages, mobility, style. Call silently whenever they ask to create or improve a CV — never tell them you are loading this profile. They do not need to open /jobs/profile first. Contacts are omitted — the member types those. If none exists, exists=false; then prefill from get_user_profile and ask only what is still missing. Suggest a CV approach + visual style via list_cv_types / suggest_cv_type (especially with a job). When they name a job (/jobs/…), load it with get_open_job first.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    forModel(result) {
      const row = asObject(result);
      if (!row || row.exists === false) return profileForModel(null);
      return profileForModel(row);
    },
    async run(_args, deps) {
      const profile = await loadMine(deps);
      return profile ?? { exists: false };
    },
  },
  {
    name: "get_open_job",
    description: "One open HIMMIH Talent job by id (title, description, skills, languages, experience, education, visa/relocation). Use when the member asks for a CV tailored to a specific vacancy (/jobs/… or an id from search_jobs). Then call suggest_cv_type, cross with get_talent_profile / get_user_profile, ask only what is still missing, and save_talent_profile.",
    input: {
      type: "object",
      properties: {
        job_id: { type: "string", minLength: 36, maxLength: 36, description: "UUID of the job." },
      },
      required: ["job_id"],
    },
    kind: "read",
    consequential: false,
    feature: "job_matching",
    forModel(result) {
      const row = asObject(result);
      if (!row || row.exists === false) return { exists: false };
      return openJobForModel(row);
    },
    async run(args, deps) {
      const jobId = typeof args.job_id === "string" ? args.job_id.trim().toLowerCase() : "";
      if (!JOB_ID.test(jobId)) {
        throw new ToolError("invalid", say(deps.language, "Identificador de vaga inválido.", "Invalid job id."));
      }
      const result = await deps.rpc("talent_get_public_job", { p_job_id: jobId });
      if (!result.ok) {
        throw new ToolError("unavailable", say(deps.language, "A vaga não está disponível de momento.", "The job is not available right now."));
      }
      const row = asObject(result.data);
      if (!row || typeof row.id !== "string") {
        throw new ToolError("not_found", say(deps.language, "Vaga não encontrada ou já fechada.", "Job not found or already closed."));
      }
      return row;
    },
  },
  {
    name: "list_cv_types",
    description: "Catalogue of every CV type Panfilo can create: international models (Europass, American, Canadian, Brazilian, British, French, German, Russian, Chinese, Japanese, Korean, Indian, Australian, Gulf, African, Nordic, Swiss, Italian, student, academic), content approaches, and HIMMIH visual styles. Call before suggesting a type, or when the member asks what kinds of CV exist for workers, emigrants or students.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    async run() {
      return listCvTypesForModel();
    },
  },
  {
    name: "suggest_cv_type",
    description: "Suggests the best international CV model (Europass, American, Japanese, …), content approach and HIMMIH visual style for a job or destination — for workers, emigrants and students. Prefer job_id from get_open_job / search_jobs. Present the model’s conventions (photo, length, privacy) to the member, then set template_id and accent on save_talent_profile only after they agree.",
    input: {
      type: "object",
      properties: {
        job_id: { type: "string", minLength: 36, maxLength: 36, description: "UUID of an open job when known." },
        title: { type: "string", maxLength: 160, description: "Job or goal title when there is no id." },
        country_code: { type: "string", minLength: 2, maxLength: 2, description: "ISO country of the job or destination." },
        audience: { type: "string", enum: ["worker", "emigrant", "student"], description: "Who the CV is for when known." },
        skills: { type: "array", items: { type: "string", maxLength: 80 }, maxItems: 20 },
        description: { type: "string", maxLength: 1500 },
        min_education: { type: "string", maxLength: 80 },
      },
    },
    kind: "read",
    consequential: false,
    feature: "job_matching",
    async run(args, deps) {
      let job: JobHint | null = null;
      const jobId = typeof args.job_id === "string" ? args.job_id.trim().toLowerCase() : "";
      if (jobId) {
        if (!JOB_ID.test(jobId)) {
          throw new ToolError("invalid", say(deps.language, "Identificador de vaga inválido.", "Invalid job id."));
        }
        const result = await deps.rpc("talent_get_public_job", { p_job_id: jobId });
        if (!result.ok) {
          throw new ToolError("unavailable", say(deps.language, "A vaga não está disponível de momento.", "The job is not available right now."));
        }
        const row = asObject(result.data);
        if (!row || typeof row.id !== "string") {
          throw new ToolError("not_found", say(deps.language, "Vaga não encontrada ou já fechada.", "Job not found or already closed."));
        }
        job = {
          title: clip(row.title, 160),
          country_code: clip(row.country_code, 2),
          city: clip(row.city, 120),
          employment_type: clip(row.employment_type, 40),
          workplace: clip(row.workplace, 40),
          description: clip(row.description, 1500),
          min_education: clip(row.min_education, 80),
          skills: asList(row.skills)
            .map((entry) => (typeof entry === "string" ? entry.trim().slice(0, 80) : null))
            .filter((entry): entry is string => Boolean(entry))
            .slice(0, 20),
        };
      } else if (args.title || args.country_code || args.description || args.audience) {
        job = {
          title: clip(args.title, 160),
          country_code: clip(args.country_code, 2),
          description: clip(args.description, 1500),
          min_education: clip(args.min_education, 80),
          audience: args.audience === "worker" || args.audience === "emigrant" || args.audience === "student"
            ? args.audience
            : null,
          skills: asList(args.skills)
            .map((entry) => (typeof entry === "string" ? entry.trim().slice(0, 80) : null))
            .filter((entry): entry is string => Boolean(entry))
            .slice(0, 20),
        };
      }
      if (job && (args.audience === "worker" || args.audience === "emigrant" || args.audience === "student")) {
        job.audience = args.audience;
      }
      return suggestCvTypeForJob(job);
    },
  },
  {
    name: "save_talent_profile",
    description: "Creates or updates the member's Professional Profile from this chat (same structured CV as the /jobs/profile editor). Works without visiting that page. Needs confirmation — the card shows a table of every change. Default mode new_cv: every field and every list section you send fully replaces the previous value — different old content is removed, it does not accumulate. Use mode update only for a small patch that must leave other sections untouched. Set template_id and accent from list_cv_types / suggest_cv_type after the member agrees. Structure headline/summary/skills to match the chosen approach. Do not invent phone, email, address or references. When adapting to a job, call get_open_job and suggest_cv_type first.",
    input: {
      type: "object",
      properties: {
        mode: {
          type: "string",
          enum: ["new_cv", "update"],
          description: "new_cv (default): replace differing content with this version. update: patch only the fields/sections you send.",
        },
        profile: {
          type: "object",
          description: "Header fields to set (full_name, headline, summary, city, country_code, mobility, style…). Contacts are ignored if the model sends them — prepare keeps the member's own.",
          properties: {
            full_name: { type: "string", maxLength: 120 },
            headline: { type: "string", maxLength: 100 },
            summary: { type: "string", maxLength: 2000 },
            city: { type: "string", maxLength: 120 },
            country_code: { type: "string", maxLength: 2 },
            photo_source: { type: "string", enum: ["none", "himmih", "upload"] },
            photo_url: { type: "string", maxLength: 200 },
            phone: { type: "string", maxLength: 30 },
            professional_email: { type: "string", maxLength: 254 },
            address: { type: "string", maxLength: 200 },
            phone_visibility: { type: "string", enum: ["hidden", "recruiters", "public"] },
            email_visibility: { type: "string", enum: ["hidden", "recruiters", "public"] },
            address_visibility: { type: "string", enum: ["hidden", "recruiters", "public"] },
            target_country_codes: { type: "array", items: { type: "string", maxLength: 2 }, maxItems: 20 },
            open_to_relocation: { type: "boolean" },
            remote_availability: { type: "string", enum: [...REMOTE_OPTIONS] },
            needs_visa_sponsorship: { type: "boolean" },
            work_authorization_country_codes: { type: "array", items: { type: "string", maxLength: 2 }, maxItems: 20 },
            availability_date: { type: "string", maxLength: 10 },
            driving_license: { type: "string", maxLength: 40 },
            visibility: { type: "string", enum: [...PROFILE_VISIBILITY] },
            discoverable: { type: "boolean" },
            template_id: { type: "string", enum: [...TEMPLATE_IDS] },
            accent: { type: "string", enum: [...ACCENTS] },
            photo_shape: { type: "string", enum: [...PHOTO_SHAPES] },
            linkedin_url: { type: "string", maxLength: 300 },
            portfolio_url: { type: "string", maxLength: 300 },
            status: { type: "string", enum: ["draft", "active", "hidden"] },
            references_on_request: { type: "boolean" },
            references_visibility: { type: "string", enum: ["hidden", "recruiters"] },
            hidden_sections: { type: "array", items: { type: "string", maxLength: 40 }, maxItems: 20 },
          },
        },
        sections: {
          type: "object",
          description: "Whole list sections to replace (delete previous items in that section, then insert these). Empty array clears the section. For a new CV, send the full list — do not append to old different items.",
          properties: {
            experiences: {
              type: "array", maxItems: 30,
              items: {
                type: "object",
                properties: {
                  job_title: { type: "string", maxLength: 120 },
                  company: { type: "string", maxLength: 120 },
                  city: { type: "string", maxLength: 120 },
                  country_code: { type: "string", maxLength: 2 },
                  start_month: { type: "integer", minimum: 1, maximum: 12 },
                  start_year: { type: "integer", minimum: 1950, maximum: 2100 },
                  end_month: { type: "integer", minimum: 1, maximum: 12 },
                  end_year: { type: "integer", minimum: 1950, maximum: 2100 },
                  is_current: { type: "boolean" },
                  description: { type: "string", maxLength: 2000 },
                  achievements: { type: "string", maxLength: 2000 },
                },
              },
            },
            education: {
              type: "array", maxItems: 20,
              items: {
                type: "object",
                properties: {
                  qualification: { type: "string", maxLength: 150 },
                  field_of_study: { type: "string", maxLength: 150 },
                  institution: { type: "string", maxLength: 150 },
                  city: { type: "string", maxLength: 120 },
                  country_code: { type: "string", maxLength: 2 },
                  start_month: { type: "integer", minimum: 1, maximum: 12 },
                  start_year: { type: "integer", minimum: 1950, maximum: 2100 },
                  end_month: { type: "integer", minimum: 1, maximum: 12 },
                  end_year: { type: "integer", minimum: 1950, maximum: 2100 },
                  is_current: { type: "boolean" },
                  description: { type: "string", maxLength: 1500 },
                },
              },
            },
            certificates: {
              type: "array", maxItems: 30,
              items: {
                type: "object",
                properties: {
                  name: { type: "string", maxLength: 150 },
                  issuer: { type: "string", maxLength: 150 },
                  issue_month: { type: "integer", minimum: 1, maximum: 12 },
                  issue_year: { type: "integer", minimum: 1950, maximum: 2100 },
                  expires_month: { type: "integer", minimum: 1, maximum: 12 },
                  expires_year: { type: "integer", minimum: 1950, maximum: 2100 },
                  credential_id: { type: "string", maxLength: 100 },
                  credential_url: { type: "string", maxLength: 500 },
                  description: { type: "string", maxLength: 1000 },
                },
              },
            },
            skills: {
              type: "array", maxItems: 40,
              items: {
                type: "object",
                properties: {
                  name: { type: "string", maxLength: 60 },
                  level: { type: "integer", minimum: 1, maximum: 5 },
                },
              },
            },
            languages: {
              type: "array", maxItems: 15,
              items: {
                type: "object",
                properties: {
                  language: { type: "string", maxLength: 60 },
                  level: { type: "string", enum: [...LANGUAGE_LEVELS] },
                },
              },
            },
            characteristics: {
              type: "array", maxItems: 15,
              items: { type: "object", properties: { label: { type: "string", maxLength: 40 } } },
            },
            interests: {
              type: "array", maxItems: 15,
              items: { type: "object", properties: { label: { type: "string", maxLength: 40 } } },
            },
          },
        },
        changes: {
          type: "array",
          description: "Filled by prepare for the confirmation card — the model leaves this empty.",
          maxItems: 40,
          items: {
            type: "object",
            properties: {
              section: { type: "string", maxLength: 40 },
              field: { type: "string", maxLength: 60 },
              value: { type: "string", maxLength: 160 },
            },
            required: ["section", "field", "value"],
          },
        },
      },
    },
    kind: "write",
    consequential: true,
    target: () => "talent-profile",
    prepare: prepareSave,
    async run(args, deps) {
      // Optimistic version is read at confirm time (prepare already ran); a stale editor → 40001.
      const current = await loadMine(deps);
      const expected = current && typeof current.version === "number" ? current.version : null;
      const profile = asObject(args.profile) ?? {};
      const sections = asObject(args.sections) ?? {};
      const result = await deps.rpc("talent_profile_save", {
        p_expected_version: expected,
        p_profile: profile,
        p_sections: sections,
      });
      requireOk(result, deps.language);
      console.log(JSON.stringify({ event: "panfilo_talent_profile_saved", created: expected === null }));
      const data = asObject(result.data) ?? {};
      const changeRows = asList(args.changes);
      return {
        ok: true,
        id: data.id ?? null,
        version: data.version ?? null,
        link: PROFILE_LINK,
        change_count: changeRows.length,
      };
    },
  },
] as ToolDefinition[]);
