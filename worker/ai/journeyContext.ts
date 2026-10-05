import {
  DISCOVERY_UPDATABLE_FIELDS,
  type DiscoveryCatalog,
  type DiscoveryDocument,
} from "../../src/lib/panfiloDiscovery";
import type { BrainFeature, BrainInstruction } from "../../src/lib/panfiloBrain";
import { callUserRpc, callUserSelect, callUserWrite, type SupabaseRpcEnv } from "../supabaseRpc";

/**
 * The active brain, in the order every reader uses (the admin's authoring order). Selection
 * against the budget happens where the prompt is built (src/lib/panfiloBrain.ts).
 */
const BRAIN_QUERY = "journey_ai_instructions?select=id,title,category,content,created_at&is_active=eq.true&order=created_at.asc,id.asc";

function toBrain(data: unknown): Array<BrainInstruction & { id: string }> {
  return rows(data).map((row) => ({
    id: String(row.id),
    title: String(row.title ?? ""),
    category: String(row.category ?? ""),
    content: String(row.content ?? ""),
    created_at: typeof row.created_at === "string" ? row.created_at : null,
  }));
}

/** The active brain alone. Null on failure: a prompt must not silently lose the admin's rules. */
export async function loadBrain(token: string, env: SupabaseRpcEnv): Promise<Array<BrainInstruction & { id: string }> | null> {
  try {
    const result = await callUserSelect(BRAIN_QUERY, token, env);
    return result.ok ? toBrain(result.data) : null;
  } catch {
    return null;
  }
}

/**
 * Everything the v2 discovery turn reads from Postgres, always AS THE USER (their JWT, so RLS
 * scopes every row) — the same tables and filters the journey page reads, so the server builds
 * exactly the prompt the browser would have built.
 */

export interface DiscoveryState {
  profile: Record<string, unknown> | null;
  documents: DiscoveryDocument[];
  brain: Array<BrainInstruction & { id: string }>;
}

export interface LegacyMessage {
  role: "user" | "assistant";
  content: string;
  createdAt: string | null;
}

const DOCUMENTS_MAX = 200;
const LEGACY_MESSAGES_MAX = 300;

function rows(data: unknown): Record<string, unknown>[] {
  return Array.isArray(data) ? data.filter((row) => row && typeof row === "object") as Record<string, unknown>[] : [];
}

/** Narrowed exactly like the page's toJourneyDocument(): the prompt must see the same values. */
function toDiscoveryDocument(row: Record<string, unknown>): DiscoveryDocument {
  return {
    title: String(row.title ?? ""),
    level: Number(row.level),
    status: typeof row.status === "string" ? row.status : "pending",
    // The file key moved to storage_key (image_url could never hold it); either means "uploaded".
    image_url: typeof row.storage_key === "string" && row.storage_key ? row.storage_key : typeof row.image_url === "string" ? row.image_url : null,
    is_completed: row.is_completed === true,
    ai_feedback: typeof row.ai_feedback === "string" ? row.ai_feedback : null,
    analysis_result: typeof row.analysis_result === "string" ? row.analysis_result : null,
    ai_suggestions: Array.isArray(row.ai_suggestions) ? row.ai_suggestions.map(String) : null,
  };
}

/**
 * The profile, documents and brain for one turn. Null when any read fails: answering without
 * the profile or the admin's rules would make Panfilo re-ask everything or ignore the brain,
 * so the turn stops before any money is reserved.
 */
export async function loadDiscoveryState(token: string, userId: string, env: SupabaseRpcEnv): Promise<DiscoveryState | null> {
  try {
    const uid = encodeURIComponent(userId);
    const [profileRes, documentsRes, brainRes] = await Promise.all([
      callUserSelect(`journey_profiles?select=${DISCOVERY_UPDATABLE_FIELDS.join(",")}&id=eq.${uid}&limit=1`, token, env),
      callUserSelect(
        `journey_documents?select=title,level,status,image_url,storage_key,is_completed,ai_feedback,analysis_result,ai_suggestions`
          + `&user_id=eq.${uid}&order=created_at.asc&limit=${DOCUMENTS_MAX}`,
        token,
        env,
      ),
      callUserSelect(BRAIN_QUERY, token, env),
    ]);
    if (!profileRes.ok || !documentsRes.ok || !brainRes.ok) return null;
    return {
      profile: rows(profileRes.data)[0] ?? null,
      documents: rows(documentsRes.data).map(toDiscoveryDocument),
      brain: toBrain(brainRes.data),
    };
  } catch {
    return null;
  }
}

/**
 * The platform catalog Panfilo may link to, with the page's filters and order, limited to
 * what the prompt uses. A failed part becomes an empty list, as on the page.
 */
export async function loadDiscoveryCatalog(token: string, env: SupabaseRpcEnv): Promise<DiscoveryCatalog | null> {
  try {
    const [groupsRes, specialistsRes, scholarshipsRes, jobsRes] = await Promise.all([
      callUserSelect(`community_groups?select=id,name,category&order=members_count.desc.nullslast&limit=8`, token, env),
      callUserSelect(`business_profiles?select=id,business_name,categories&status=eq.active&limit=6`, token, env),
      callUserSelect(`scholarships?select=id,title,country&limit=4`, token, env),
      // HIMMIH Talent's open jobs (the legacy jobs table is retired): { enabled, jobs: [...] }.
      callUserRpc("talent_list_open_jobs", { p_limit: 6 }, token, env),
    ]);
    const text = (value: unknown) => (typeof value === "string" ? value : null);
    const talentJobs = jobsRes.ok && jobsRes.data && typeof jobsRes.data === "object" ? (jobsRes.data as { jobs?: unknown }).jobs : null;
    return {
      groups: (groupsRes.ok ? rows(groupsRes.data) : []).map((g) => ({ id: String(g.id), name: String(g.name ?? ""), category: text(g.category) })),
      specialists: (specialistsRes.ok ? rows(specialistsRes.data) : []).map((b) => ({
        id: String(b.id),
        name: String(b.business_name ?? ""),
        categories: Array.isArray(b.categories) ? b.categories.map(String) : null,
      })),
      scholarships: (scholarshipsRes.ok ? rows(scholarshipsRes.data) : []).map((s) => ({ id: String(s.id), title: String(s.title ?? ""), country: text(s.country) })),
      jobs: rows(talentJobs).map((j) => ({ id: String(j.id), title: String(j.title ?? ""), country: text(j.country_code) })),
    };
  } catch {
    return null;
  }
}

/**
 * The discovery chat as the page stored it before v2 (one row per message). Null on any
 * failure — the caller must then NOT mark the history as imported.
 */
export async function loadLegacyDiscoveryMessages(token: string, userId: string, env: SupabaseRpcEnv): Promise<LegacyMessage[] | null> {
  try {
    const result = await callUserSelect(
      `journey_discovery_messages?select=role,content,created_at&user_id=eq.${encodeURIComponent(userId)}`
        + `&order=created_at.asc,id.asc&limit=${LEGACY_MESSAGES_MAX}`,
      token,
      env,
    );
    if (!result.ok || !Array.isArray(result.data)) return null;
    return rows(result.data)
      .filter((row) => (row.role === "user" || row.role === "assistant") && typeof row.content === "string")
      .map((row) => ({
        role: row.role as "user" | "assistant",
        content: row.content as string,
        createdAt: typeof row.created_at === "string" ? row.created_at : null,
      }));
  } catch {
    return null;
  }
}

/** The profile fields the interview prompts use. {} when the user has no profile row; null on failure. */
export async function loadInterviewProfile(token: string, userId: string, env: SupabaseRpcEnv): Promise<Record<string, unknown> | null> {
  try {
    const result = await callUserSelect(
      `journey_profiles?select=origin_country,destination_country,visa_type,goal_type,purpose,initial_budget,budget_currency`
        + `&id=eq.${encodeURIComponent(userId)}&limit=1`,
      token,
      env,
    );
    if (!result.ok) return null;
    return rows(result.data)[0] ?? {};
  } catch {
    return null;
  }
}

/** The interview chat as the page stored it before v2 (a JSON array). Null on any failure. */
export async function loadLegacyInterviewMessages(token: string, userId: string, env: SupabaseRpcEnv): Promise<LegacyMessage[] | null> {
  try {
    const result = await callUserSelect(
      `journey_ai_outputs?select=interview_chat_messages&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
      token,
      env,
    );
    if (!result.ok || !Array.isArray(result.data)) return null;
    const stored = rows(result.data)[0]?.interview_chat_messages;
    if (!Array.isArray(stored)) return [];
    return stored
      .filter((m: any) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string')
      .slice(-LEGACY_MESSAGES_MAX)
      .map((m: any) => ({ role: m.role, content: m.content, createdAt: null }));
  } catch {
    return null;
  }
}

/** One journey document, read as the user (RLS: only their own). Null when it does not exist. */
export async function loadReviewDocument(
  token: string,
  documentId: string,
  env: SupabaseRpcEnv,
): Promise<{ id: string; title: string; storage_key: string | null } | null | "error"> {
  try {
    const result = await callUserSelect(
      `journey_documents?select=id,title,storage_key&id=eq.${encodeURIComponent(documentId)}&limit=1`,
      token,
      env,
    );
    if (!result.ok) return "error";
    const row = rows(result.data)[0];
    if (!row) return null;
    return {
      id: String(row.id),
      title: String(row.title ?? ""),
      storage_key: typeof row.storage_key === "string" && row.storage_key ? row.storage_key : null,
    };
  } catch {
    return "error";
  }
}

/**
 * What the document review prompt needs besides the document: the account name the page always
 * used (auth user_metadata.full_name), three profile fields and the brain. Null on any failure.
 */
export async function loadReviewContext(
  token: string,
  userId: string,
  env: SupabaseRpcEnv,
): Promise<{ userName: string | null; profile: Record<string, unknown> | null; brain: DiscoveryState["brain"] } | null> {
  try {
    const [authRes, profileRes, brainRes] = await Promise.all([
      fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
        headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_ANON_KEY },
        signal: AbortSignal.timeout(10_000),
      }),
      callUserSelect(`journey_profiles?select=origin_country,destination_country,visa_type&id=eq.${encodeURIComponent(userId)}&limit=1`, token, env),
      callUserSelect(BRAIN_QUERY, token, env),
    ]);
    if (!authRes.ok || !profileRes.ok || !brainRes.ok) return null;
    const auth = (await authRes.json().catch(() => null)) as { user_metadata?: { full_name?: unknown } } | null;
    const fullName = auth?.user_metadata?.full_name;
    return {
      userName: typeof fullName === "string" && fullName.trim() ? fullName : null,
      profile: rows(profileRes.data)[0] ?? null,
      brain: toBrain(brainRes.data),
    };
  } catch {
    return null;
  }
}

/**
 * Feeds the admin's brain-usage charts with the instructions a prompt really carried, through
 * log_ai_instruction_usage (which only records active instructions and known features).
 * Best effort: never fails a turn.
 */
export async function logBrainUsage(
  token: string,
  included: ReadonlyArray<{ id?: string }>,
  feature: BrainFeature,
  env: SupabaseRpcEnv,
): Promise<void> {
  const ids = included.map((inst) => inst.id).filter((id): id is string => typeof id === "string");
  if (ids.length === 0) return;
  try {
    const result = await callUserRpc("log_ai_instruction_usage", { p_instruction_ids: ids, p_feature: feature }, token, env);
    if (!result.ok) console.error(JSON.stringify({ event: "ai_brain_usage_log_failed", status: result.status }));
  } catch {
    console.error(JSON.stringify({ event: "ai_brain_usage_log_failed", status: 0 }));
  }
}

/**
 * Removes the user's pre-v2 AI chat copies from Postgres, so "delete all my AI data" also
 * covers what the page stored before the Durable Object existed. True when both are gone.
 */
export async function eraseLegacyConversations(token: string, userId: string, env: SupabaseRpcEnv): Promise<boolean> {
  try {
    const uid = encodeURIComponent(userId);
    const [discovery, interview] = await Promise.all([
      callUserWrite("DELETE", `journey_discovery_messages?user_id=eq.${uid}`, undefined, token, env),
      callUserWrite("PATCH", `journey_ai_outputs?user_id=eq.${uid}`, { interview_chat_messages: [] }, token, env),
    ]);
    return discovery.ok && interview.ok;
  } catch {
    return false;
  }
}
