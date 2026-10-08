/**
 * Deterministic identifiers for the load tooling.
 *
 * Every id the fake database hands out, and every simulated user's `sub`, is derived from a
 * seed string through SHA-256 — so a run is reproducible, a fixture row has the same id on every
 * restart, and user N is the same account on every thread without any coordination.
 */
import { createHash } from 'node:crypto';

/** Version-4-shaped, RFC 4122 variant — what Postgres' `uuid` type and the Worker's UUID_RE accept. */
export const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * A uuid derived from `seed`: the first 16 bytes of sha256(seed) with the version and variant
 * bits set, so it is indistinguishable in shape from a random v4 uuid.
 * @param {string} seed
 * @returns {string}
 */
export function deterministicUuid(seed) {
  const bytes = createHash('sha256').update(seed).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 10xx
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * A stable, well-spread 32-bit hash of a string (FNV-1a). Used to pick fixture vocabulary
 * deterministically; never for anything security-relevant.
 * @param {string} input
 * @returns {number}
 */
export function hash32(input) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Picks one element of `list` for `seed`, deterministically.
 * @template T
 * @param {readonly T[]} list
 * @param {string} seed
 * @returns {T}
 */
export function pick(list, seed) {
  return list[hash32(seed) % list.length];
}
