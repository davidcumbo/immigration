/**
 * Re-export shim — the ranker moved to worker-feed/ranker.ts (ADR 0001, Phase 1).
 *
 * The implementation lives in exactly one place (worker-feed/ranker.ts, pure,
 * no I/O). This file stays so every existing import in worker/ (`./ranker`,
 * `../feed/ranker`) keeps working unchanged. Delete this shim only when the
 * last importer in worker/ has moved to worker-feed/ (Phase 2 relocation).
 */
export * from '../../worker-feed/ranker';
