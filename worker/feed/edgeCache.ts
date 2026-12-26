/**
 * Re-export shim — the colo cache tier moved to worker-feed/edgeCache.ts
 * (ADR 0001, Phase 1).
 *
 * The implementation lives in exactly one place (worker-feed/edgeCache.ts,
 * zero imports). This file stays so every existing import in worker/
 * (`./edgeCache`, `../feed/edgeCache`) keeps working unchanged. Delete this
 * shim only when the last importer in worker/ has moved to worker-feed/
 * (Phase 2 relocation).
 */
export * from '../../worker-feed/edgeCache';
