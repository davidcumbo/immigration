/**
 * A short picture of the member's journey, taken at enqueue time as the member.
 * The queue carries this snapshot, never the JWT. The runtime answers from it
 * when the question is about the plan. Writes still wait for a person.
 */

const CONTEXT_CHARS = 6_000;

export type MemberRpc = (fn: string, args: Record<string, unknown>) => Promise<{ ok: boolean; data: unknown }>;
export type MemberSelect = (query: string) => Promise<{ ok: boolean; data: unknown }>;

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function clip(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value.trim().slice(0, 200);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.slice(0, 12).map(clip);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, 24)) {
      if (/email|phone|token|password|secret|apikey|api_key/i.test(key)) continue;
      out[key] = clip(item);
    }
    return out;
  }
  return null;
}

/** What the trip runtime may read without calling the member's tools again. */
export async function memberContextSnapshot(
  rpc: MemberRpc,
  select: MemberSelect,
): Promise<Record<string, unknown> | null> {
  const [dashboard, profile] = await Promise.all([
    rpc("relocation_dashboard_v1", {}),
    select("profiles?select=full_name,bio,interests,languages,nationality,current_country,destination_country&limit=1"),
  ]);
  const dash = dashboard.ok && dashboard.data && typeof dashboard.data === "object" ? clip(dashboard.data) : null;
  const row = profile.ok && Array.isArray(profile.data) && profile.data[0] && typeof profile.data[0] === "object"
    ? clip(profile.data[0])
    : null;
  if (!dash && !row) return null;
  const snapshot: Record<string, unknown> = {
    taken_at: new Date().toISOString(),
    profile: row,
    journey: dash,
  };
  const encoded = JSON.stringify(snapshot);
  if (encoded.length <= CONTEXT_CHARS) return snapshot;
  return {
    taken_at: snapshot.taken_at,
    profile: row,
    journey: typeof dash === "object" && dash ? { summary: "Journey is on the Travel Dashboard. Open /my-journey for the full plan." } : null,
  };
}

export function contextForQueue(snapshot: Record<string, unknown> | null): Record<string, unknown> | undefined {
  if (!snapshot) return undefined;
  const name = text((snapshot.profile as { full_name?: unknown } | null)?.full_name, 80);
  return name ? { ...snapshot, display_name: name } : snapshot;
}
