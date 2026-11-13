/**
 * One Apify run for a source the member asked about. The token is a Worker secret.
 * A run that does not finish returns no rows. Nothing here invents a price, a law or a job.
 */

const RUN_SECONDS = 20;
const ROW_CAP = 8;
const MAX_INFLIGHT = 2;
const SECRET_KEY = /email|phone|token|password|secret|apikey|api_key|contact/i;
let inflight = 0;

export type ApifyRun =
  | { ok: true; items: Array<Record<string, unknown>> }
  | { ok: false; reason: "timeout" | "refused" };

export function apifyActorId(actor: string): string {
  return actor.trim().replaceAll("/", "~");
}

export function redactApifyRow(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value).slice(0, 24)) {
    if (SECRET_KEY.test(key)) continue;
    if (typeof item === "string") out[key] = item.trim().slice(0, 400);
    else if (typeof item === "number" && Number.isFinite(item)) out[key] = item;
    else if (typeof item === "boolean") out[key] = item;
  }
  return out;
}

export async function runApifyActor(
  token: string,
  actor: string,
  input: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
  waitMs = RUN_SECONDS * 1000,
): Promise<ApifyRun> {
  if (inflight >= MAX_INFLIGHT) return { ok: false, reason: "refused" };
  inflight += 1;
  try {
    return await runApifyActorOnce(token, actor, input, fetchImpl, waitMs);
  } finally {
    inflight -= 1;
  }
}

async function runApifyActorOnce(
  token: string,
  actor: string,
  input: Record<string, unknown>,
  fetchImpl: typeof fetch,
  waitMs: number,
): Promise<ApifyRun> {
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const started = await fetchImpl(`https://api.apify.com/v2/acts/${apifyActorId(actor)}/runs`, {
    method: "POST",
    headers,
    body: JSON.stringify(input),
  }).catch(() => null);
  if (!started?.ok) return { ok: false, reason: "refused" };
  const body = await started.json().catch(() => null) as { data?: { id?: string; status?: string; defaultDatasetId?: string } } | null;
  const runId = body?.data?.id;
  const datasetId = body?.data?.defaultDatasetId;
  if (!runId) return { ok: false, reason: "refused" };
  if (!datasetId) {
    await fetchImpl(`https://api.apify.com/v2/actor-runs/${runId}/abort`, { method: "POST", headers }).catch(() => undefined);
    return { ok: false, reason: "refused" };
  }

  let status = body.data?.status ?? "READY";
  const deadline = Date.now() + waitMs;
  while ((status === "READY" || status === "RUNNING") && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(1_000, Math.max(0, deadline - Date.now()))));
    const check = await fetchImpl(`https://api.apify.com/v2/actor-runs/${runId}`, { headers }).catch(() => null);
    if (!check?.ok) break;
    const next = await check.json().catch(() => null) as { data?: { status?: string } } | null;
    status = next?.data?.status ?? "RUNNING";
  }
  if (status === "SUCCEEDED") {
    const items = await fetchImpl(
      `https://api.apify.com/v2/datasets/${datasetId}/items?clean=true&limit=${ROW_CAP}`,
      { headers },
    ).catch(() => null);
    if (!items?.ok) return { ok: false, reason: "refused" };
    const data = await items.json().catch(() => null);
    const rows = Array.isArray(data) ? data : [];
    return { ok: true, items: rows.slice(0, ROW_CAP).map(redactApifyRow) };
  }
  await fetchImpl(`https://api.apify.com/v2/actor-runs/${runId}/abort`, { method: "POST", headers }).catch(() => undefined);
  return { ok: false, reason: status === "READY" || status === "RUNNING" ? "timeout" : "refused" };
}

export const APIFY_NOT_CONNECTED =
  "This source is not connected. Explain what you understood and recommend the official page. Do not invent a price, a law, a fee or a job.";

/** The actor did not return a quote. An empty list would look like "no flights". */
export class SourceUnavailable extends Error {
  constructor(readonly reason: "timeout" | "refused" | "needs_airport_code") {
    super(reason);
  }
}
