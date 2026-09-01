/** Shared public suggestions; one authenticated SECURITY INVOKER RPC per cache miss. */
import { cacheGetOrSet } from './cache';
import { cacheKeys } from './keys';
import { callJsonRpc, type RpcEnv } from './rpc';
import { TTL } from './ttl';

export interface BusinessSuggestions {
  specialists: Record<string, unknown>[];
  communities: Record<string, unknown>[];
  services: Record<string, unknown>[];
}

function isRecordArray(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every((row) => typeof row === 'object' && row !== null);
}

export function isBusinessSuggestions(value: unknown): value is BusinessSuggestions {
  if (typeof value !== 'object' || value === null) return false;
  const payload = value as Record<string, unknown>;
  return isRecordArray(payload.specialists)
    && isRecordArray(payload.communities)
    && isRecordArray(payload.services);
}

export function loadBusinessSuggestions(
  env: RpcEnv,
  token: string,
  businessId: string,
): Promise<BusinessSuggestions> {
  return cacheGetOrSet<BusinessSuggestions>(env, {
    key: cacheKeys.businessSuggestions(businessId),
    ttlSeconds: TTL.BUSINESS_SUGGESTIONS,
    resource: 'business_suggestions',
    validate: isBusinessSuggestions,
    load: async () => {
      const payload = await callJsonRpc(env, token, 'get_cached_business_suggestions', {
        p_business_id: businessId,
      }, 'business_suggestions');
      if (!isBusinessSuggestions(payload)) throw new Error('business_suggestions_rpc_shape');
      return payload;
    },
  });
}
