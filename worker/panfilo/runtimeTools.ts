/**
 * The AI runtime asks the edge to run one member-scoped READ tool during an open turn.
 * The JWT stays in the CaseSessionDO for the lock window. The shared secret proves the caller.
 */
import { timingSafeEqual } from "../sso/core";
import { CASE_SESSION_TENANT_HEADER, CASE_SESSION_USER_HEADER } from "./caseSession";
import { isRuntimeReadTool } from "./caseTools";
import { isUuid } from "./types";

export interface RuntimeToolsEnv {
  AI_RUNTIME_SHARED_SECRET?: string;
  CASE_SESSION?: DurableObjectNamespace;
}

export interface RuntimeToolAuthContext {
  orgId: string | null;
  agent: string | null;
  tenantId: string;
  caseId: string;
}

export type RunMemberTool = (
  name: string,
  args: Record<string, unknown>,
  token: string,
  userId: string,
  ctx: RuntimeToolAuthContext,
) => Promise<unknown>;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function bearer(request: Request): string {
  const header = request.headers.get("authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

export async function handleRuntimeMemberTool(
  request: Request,
  env: RuntimeToolsEnv,
  run: RunMemberTool,
): Promise<Response> {
  const secret = env.AI_RUNTIME_SHARED_SECRET?.trim() || "";
  const token = bearer(request);
  if (!secret || !token || secret.length !== token.length || !timingSafeEqual(secret, token)) {
    return json(401, { error: "unauthorized" });
  }
  if (!env.CASE_SESSION) return json(503, { error: "session_unavailable" });

  let body: { case_id?: unknown; user_id?: unknown; tenant_id?: unknown; name?: unknown; arguments?: unknown };
  try {
    body = await request.json() as typeof body;
  } catch {
    return json(400, { error: "invalid_body" });
  }
  const caseId = typeof body.case_id === "string" ? body.case_id : "";
  const userId = typeof body.user_id === "string" ? body.user_id : "";
  const tenantId = typeof body.tenant_id === "string" ? body.tenant_id : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const args = body.arguments && typeof body.arguments === "object" && !Array.isArray(body.arguments)
    ? body.arguments as Record<string, unknown>
    : {};
  if (!isUuid(caseId) || !isUuid(userId) || !isUuid(tenantId) || !name) {
    return json(400, { error: "invalid_body" });
  }
  if (!isRuntimeReadTool(name)) {
    return json(403, { error: "tool_not_allowed", name });
  }

  const stub = env.CASE_SESSION.get(env.CASE_SESSION.idFromName(`case:${caseId}`));
  const auth = await stub.fetch("https://panfilo.internal/tool-auth", {
    method: "GET",
    headers: {
      [CASE_SESSION_USER_HEADER]: userId,
      [CASE_SESSION_TENANT_HEADER]: tenantId,
    },
  });
  if (auth.status === 409) return json(409, { error: "case_unlocked" });
  if (!auth.ok) return json(404, { error: "tool_auth_missing" });
  const payload = await auth.json().catch(() => null) as {
    token?: unknown;
    org_id?: unknown;
    agent?: unknown;
  } | null;
  const memberToken = typeof payload?.token === "string" ? payload.token : "";
  if (!memberToken) return json(404, { error: "tool_auth_missing" });
  const orgId = typeof payload?.org_id === "string" && isUuid(payload.org_id) ? payload.org_id.toLowerCase() : null;
  const agent = typeof payload?.agent === "string" ? payload.agent : null;

  try {
    const result = await run(name, args, memberToken, userId, { orgId, agent, tenantId, caseId });
    return json(200, { ok: true, name, result });
  } catch {
    return json(503, { error: "tool_failed" });
  }
}
