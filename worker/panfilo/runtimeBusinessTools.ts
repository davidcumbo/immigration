/**
 * Run Business desk READ tools for the AI runtime edge bridge.
 * Social tools stay on worker/ai/tools; Business needs org scope + business RPC.
 */
import { businessToolsFor, runBusinessTool, type BusinessExecutorDeps } from "../business/panfilo/tools";
import type { BusinessRpc } from "../business/panfilo/usage";
import type { ToolKind } from "../ai/tools/registry";
import { isBusinessRuntimeReadTool } from "./caseTools";
import { isUuid } from "./types";

export interface RuntimeBusinessToolsEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SIGNING_SECRET: string;
}

export type AllowBusinessToolRate = (kind: ToolKind) => Promise<boolean>;

function memberRpc(env: RuntimeBusinessToolsEnv, token: string): BusinessRpc {
  return async (fn, args) => {
    const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        apikey: env.SUPABASE_ANON_KEY,
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(15_000),
    });
    const data = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data };
  };
}

async function offeredForOrg(rpc: BusinessRpc, orgId: string): Promise<ReadonlySet<string> | null> {
  const result = await rpc("business_panfilo_context", { p_org_id: orgId });
  if (!result.ok || !result.data || typeof result.data !== "object" || Array.isArray(result.data)) {
    return null;
  }
  const products = (result.data as { products_on?: Partial<Record<string, unknown>> }).products_on;
  return new Set(businessToolsFor(products).map((tool) => tool.name));
}

/**
 * Run one allowlisted Business read as the member. Returns null when the name is Social.
 */
export async function runRuntimeBusinessRead(input: {
  env: RuntimeBusinessToolsEnv;
  name: string;
  args: Record<string, unknown>;
  memberToken: string;
  userId: string;
  orgId: string | null | undefined;
  allowRate: AllowBusinessToolRate;
}): Promise<unknown | null> {
  if (!isBusinessRuntimeReadTool(input.name)) return null;
  const orgId = typeof input.orgId === "string" ? input.orgId.trim().toLowerCase() : "";
  if (!isUuid(orgId)) {
    return { status: "error", name: input.name, code: "unavailable", message: "Organization is missing for this turn." };
  }
  const rpc = memberRpc(input.env, input.memberToken);
  const offered = await offeredForOrg(rpc, orgId);
  if (!offered) {
    return { status: "error", name: input.name, code: "unavailable", message: "Business desk is unavailable right now." };
  }
  const deps: BusinessExecutorDeps = {
    tools: { orgId, userId: input.userId, language: "en", rpc },
    secret: input.env.SIGNING_SECRET,
    now: () => Date.now(),
    allowRate: input.allowRate,
    offered,
  };
  return runBusinessTool({ name: input.name, args: input.args }, deps);
}
