/**
 * What the Trip assistant reads when it does not already know a public fact.
 * The rows come from the weekly base (ai_source_facts). This file does not start Apify.
 * A missing or stale row is an explanation, not an invented law, fee, price or job.
 */
import type { RpcResult } from "../../supabaseRpc";
import { SOURCE_WEEK_MS } from "../sourceRefresh";
import type { ToolDefinition, ToolDeps } from "./registry";

const MISSING = {
  available: false,
  items: [] as unknown[],
  citation: false,
  booked: false,
  reply: "The weekly base has no current line for this. Explain what you understood and recommend the official page. Do not invent the missing fact.",
};

function since(deps: ToolDeps): string {
  return new Date(deps.now() - SOURCE_WEEK_MS).toISOString();
}

async function readFacts(deps: ToolDeps, source: string, scope?: string): Promise<Array<{ scope: string; body: string; fetched_at: string }>> {
  const scopeFilter = scope ? `&scope=eq.${encodeURIComponent(scope)}` : "";
  const query = `ai_source_facts?select=scope,body,fetched_at&source_key=eq.${encodeURIComponent(source)}${scopeFilter}&fetched_at=gte.${encodeURIComponent(since(deps))}&order=fetched_at.desc&limit=8`;
  let result: RpcResult;
  try {
    result = await deps.select(query);
  } catch {
    return [];
  }
  if (!result.ok || !Array.isArray(result.data)) return [];
  return result.data.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const body = typeof row.body === "string" ? row.body : "";
    const rowScope = typeof row.scope === "string" ? row.scope : "";
    const fetched = typeof row.fetched_at === "string" ? row.fetched_at : "";
    return body ? [{ scope: rowScope, body, fetched_at: fetched }] : [];
  });
}

function found(items: Array<{ scope: string; body: string; fetched_at: string }>, source: string) {
  return { available: true, items, citation: false, booked: false, source, weekly_base: true };
}

function officialHost(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("https://")) return null;
  try {
    const host = new URL(value).hostname.toLowerCase();
    const allowed =
      host.endsWith(".gov") ||
      host.endsWith(".gov.uk") ||
      host.endsWith(".gov.pt") ||
      host.endsWith(".gov.br") ||
      host.endsWith(".gov.ao") ||
      host.endsWith(".gov.ng") ||
      host.endsWith(".europa.eu") ||
      host === "europa.eu" ||
      host.endsWith(".gc.ca");
    return allowed ? host : null;
  } catch {
    return null;
  }
}

export const APIFY_SOURCE_TOOLS: ToolDefinition[] = [
  {
    name: "search_travel_advisories",
    description: "Travel advisories stored in the weekly base (US State Dept, UK FCDO, Itamaraty). A stored level and date only. Not a law and not a visa decision. If the base has no current line, explain and recommend the official page.",
    input: {
      type: "object",
      properties: { country: { type: "string", minLength: 2, maxLength: 60 } },
      required: ["country"],
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const needle = String(args.country).trim().toLowerCase();
      const [us, fcdo, itamaraty] = await Promise.all([
        readFacts(deps, "travel_advisories"),
        readFacts(deps, "fcdo_advice"),
        readFacts(deps, "itamaraty_advice"),
      ]);
      const items = [...us, ...fcdo, ...itamaraty]
        .filter((row) => row.body.toLowerCase().includes(needle) || row.scope.toLowerCase().includes(needle))
        .slice(0, 6);
      if (items.length === 0) return MISSING;
      return found(items, "travel_advisories");
    },
  },
  {
    name: "search_visa_guidance",
    description: "Visa and entry pages stored in the weekly base from official Africa portals and country visa requirement pages. Public page text only. Not a visa decision, not a fee quote, and not this member's case. If the base has no current line, explain and recommend the official portal.",
    input: {
      type: "object",
      properties: {
        topic: { type: "string", minLength: 2, maxLength: 80 },
        source: { type: "string", enum: ["africa_visa_portals", "visa_requirements", "any"] },
      },
      required: ["topic"],
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const topic = String(args.topic).trim().toLowerCase();
      const which = args.source === "africa_visa_portals" || args.source === "visa_requirements" ? args.source : "any";
      const rows =
        which === "any"
          ? [
              ...(await readFacts(deps, "africa_visa_portals")),
              ...(await readFacts(deps, "visa_requirements")),
            ]
          : await readFacts(deps, which);
      const items = rows
        .filter((row) => row.body.toLowerCase().includes(topic) || row.scope.toLowerCase().includes(topic))
        .slice(0, 6);
      if (items.length === 0) {
        return { ...MISSING, not_a_visa_decision: true, recommend_official_source: true };
      }
      return { ...found(items, which === "any" ? "visa_guidance" : which), not_a_visa_decision: true, recommend_official_source: true };
    },
  },
  {
    name: "search_immigration_statistics",
    description: "Aggregate immigration counts stored in the weekly base. Totals only. Never a person's case and never a visa probability. If the base has no current line, explain and recommend the official source.",
    input: {
      type: "object",
      properties: {
        source: { type: "string", enum: ["eurostat", "us_courts"] },
        nationality: { type: "string", maxLength: 60 },
      },
      required: ["source"],
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const source = args.source === "us_courts" ? "us_courts" : "eurostat";
      const rows = await readFacts(deps, source);
      if (rows.length === 0) return { ...MISSING, not_a_person: true, not_a_visa_decision: true };
      return { ...found(rows, source), not_a_person: true, not_a_visa_decision: true };
    },
  },
  {
    name: "search_processing_times",
    description: "Published USCIS processing times stored in the weekly base for I-130, I-485 or I-765. A wait time, not an approval and not this member's case.",
    input: {
      type: "object",
      properties: { form: { type: "string", maxLength: 20 } },
      required: ["form"],
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const form = String(args.form).trim().toUpperCase();
      const rows = await readFacts(deps, "uscis", form);
      if (rows.length === 0) return { ...MISSING, not_a_visa_decision: true };
      return { ...found(rows, "uscis.gov"), not_a_visa_decision: true };
    },
  },
  {
    name: "search_portugal_guidance",
    description: "Text stored from the official Portugal pages in the weekly base. It is not a cited law. If the base has no current line, explain the question and recommend AIMA and the visa portal.",
    input: {
      type: "object",
      properties: { question: { type: "string", minLength: 8, maxLength: 280 } },
      required: ["question"],
    },
    kind: "read",
    consequential: false,
    async run(_args, deps) {
      const rows = await readFacts(deps, "official_page");
      const items = rows.filter((row) => row.scope === "aima.gov.pt" || row.scope === "vistos.mne.gov.pt");
      if (items.length === 0) return { ...MISSING, citation: false, visa_approval_claimed: false, recommend_official_source: true };
      return { ...found(items, "portugal"), citation: false, visa_approval_claimed: false, recommend_official_source: true };
    },
  },
  {
    name: "search_external_jobs",
    description: "External job boards are not in the weekly base and are not HIMMIH Talent. Use search_jobs for HIMMIH jobs. This tool returns no listing.",
    input: {
      type: "object",
      properties: {
        source: { type: "string", enum: ["career_sites", "career_board"] },
        title: { type: "string", minLength: 2, maxLength: 80 },
        location: { type: "string", maxLength: 80 },
      },
      required: ["source", "title"],
    },
    kind: "read",
    consequential: false,
    async run() {
      return {
        available: false,
        items: [],
        citation: false,
        himmih_talent: false,
        reply: "External job boards are not in the weekly base. HIMMIH Talent is the jobs list. Do not invent a job.",
      };
    },
  },
  {
    name: "read_official_page",
    description: "Read one official page already stored in the weekly base (.gov, .gov.uk, .gov.pt, .gov.br, .gov.ao, .gov.ng, europa.eu, .gc.ca). Other sites are refused. The stored text is not a law unless a separate tool returns version and date.",
    input: {
      type: "object",
      properties: { url: { type: "string", minLength: 12, maxLength: 300 } },
      required: ["url"],
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const host = officialHost(args.url);
      if (!host) {
        return { available: false, items: [], citation: false, reply: "Only an official government page can be read. Recommend that page instead of inventing the rule." };
      }
      const rows = await readFacts(deps, "official_page", host);
      if (rows.length === 0) return MISSING;
      return { ...found(rows, host), citation: false };
    },
  },
];
