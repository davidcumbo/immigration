/**
 * ES256 access tokens shaped exactly like Supabase's, signed with a LOCAL key.
 *
 * The Worker (worker/index.ts, verifyAccessTokenLocally) accepts a token only if the header
 * says `alg: ES256` and carries a `kid` found in `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`,
 * the signature verifies, `exp` is in the future and `sub` is non-empty. The fake Supabase server
 * publishes the public half of a key generated at startup; this module signs with the private
 * half, so the Worker's local verification passes and its remote `GET /auth/v1/user` confirmation
 * reaches the fake, which verifies with the same key.
 *
 * JWS requires the ECDSA signature as the raw 64-byte `r || s` concatenation, NOT the DER
 * SEQUENCE node:crypto produces by default — hence `dsaEncoding: 'ieee-p1363'` on both sides.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { deterministicUuid } from './ids.mjs';

/** The `kid` the fake JWKS publishes and every minted token names. */
export const LOAD_KID = 'load-1';

/** Default token lifetime, matching Supabase's one-hour access token. */
export const DEFAULT_TOKEN_TTL_SECONDS = 3600;

/**
 * @typedef {object} EcJwk
 * @property {'EC'} kty
 * @property {'P-256'} crv
 * @property {string} x
 * @property {string} y
 * @property {string} [d]  private scalar — present only on the private JWK
 * @property {string} [kid]
 * @property {string} [alg]
 * @property {string} [use]
 */

/**
 * @param {unknown} input
 * @returns {string}
 */
function base64url(input) {
  return Buffer.from(/** @type {any} */ (input)).toString('base64url');
}

/**
 * Generates a fresh P-256 key pair and returns both halves as JWKs carrying `kid`/`alg`, which
 * is what the Worker's JWKS loader filters on (`jwk.kty === 'EC' && jwk.alg === 'ES256' && kid`).
 * @param {string} [kid]
 * @returns {{ privateJwk: EcJwk, publicJwk: EcJwk }}
 */
export function generateEs256KeyPair(kid = LOAD_KID) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const privateJwk = /** @type {EcJwk} */ ({ ...privateKey.export({ format: 'jwk' }), kid, alg: 'ES256', use: 'sig' });
  const publicJwk = /** @type {EcJwk} */ ({ ...publicKey.export({ format: 'jwk' }), kid, alg: 'ES256', use: 'sig' });
  return { privateJwk, publicJwk };
}

/**
 * @param {EcJwk} privateJwk
 * @returns {import('node:crypto').KeyObject}
 */
export function privateKeyFromJwk(privateJwk) {
  return createPrivateKey({ key: /** @type {any} */ (privateJwk), format: 'jwk' });
}

/**
 * Accepts either half: the private scalar is dropped before import.
 * @param {EcJwk} jwk
 * @returns {import('node:crypto').KeyObject}
 */
export function publicKeyFromJwk(jwk) {
  const { d: _d, ...publicPart } = jwk;
  return createPublicKey({ key: /** @type {any} */ (publicPart), format: 'jwk' });
}

/**
 * The `sub` of simulated user N: uuid-v4-shaped, derived from sha256('himmih-load:' + N), so five
 * million users are five million distinct, stable identities with no table to keep.
 * @param {number} n
 * @returns {string}
 */
export function userSub(n) {
  return deterministicUuid(`himmih-load:${n}`);
}

/**
 * Mints a compact JWS (header.payload.signature, base64url) the Worker verifies locally.
 *
 * @param {object} input
 * @param {string} input.sub                       the account id
 * @param {number} [input.exp]                     seconds since epoch; default now + 1 h
 * @param {number} [input.iat]                     seconds since epoch; default now
 * @param {string} [input.kid]                     default LOAD_KID
 * @param {EcJwk} [input.privateJwk]               the signing key as a JWK …
 * @param {import('node:crypto').KeyObject} [input.privateKey]  … or already imported (faster in a loop)
 * @param {string} [input.issuer]                  default the local fake's issuer
 * @param {Record<string, unknown>} [input.claims] extra claims (e.g. a `jti` to make a token unique)
 * @returns {string}
 */
export function mintToken({ sub, exp, iat, kid = LOAD_KID, privateJwk, privateKey, issuer, claims }) {
  if (typeof sub !== 'string' || sub.length === 0) throw new TypeError('mintToken: sub is required');
  const key = privateKey ?? (privateJwk ? privateKeyFromJwk(privateJwk) : null);
  if (!key) throw new TypeError('mintToken: privateJwk or privateKey is required');
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'ES256', typ: 'JWT', kid };
  const payload = {
    iss: issuer ?? 'http://127.0.0.1:54321/auth/v1',
    sub,
    aud: 'authenticated',
    role: 'authenticated',
    iat: iat ?? now,
    exp: exp ?? now + DEFAULT_TOKEN_TTL_SECONDS,
    session_id: deterministicUuid(`session:${sub}:${iat ?? now}`),
    ...(claims ?? {}),
  };
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
  const signature = sign('sha256', Buffer.from(signingInput), { key, dsaEncoding: 'ieee-p1363' });
  return `${signingInput}.${base64url(signature)}`;
}

/**
 * @param {string} part
 * @returns {Record<string, unknown> | null}
 */
function decodePart(part) {
  try {
    const parsed = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Unverified decode of the payload — for fixtures that want to know who is asking. Never a
 * security decision: verifyToken() is.
 * @param {string | null | undefined} token
 * @returns {Record<string, unknown> | null}
 */
export function decodeJwtPayload(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  return parts.length === 3 ? decodePart(parts[1]) : null;
}

/** True when a bearer string has the three dot-separated parts of a compact JWS. */
export function looksLikeJwt(token) {
  return typeof token === 'string' && token.split('.').length === 3;
}

/**
 * Verifies signature (ES256, raw r||s), `exp` and `nbf` — the same checks the Worker performs
 * locally — against one public key.
 *
 * @param {string} token
 * @param {import('node:crypto').KeyObject} publicKey
 * @param {{ now?: number, kid?: string }} [options]  `now` in seconds; `kid` to also require the header kid
 * @returns {{ ok: true, payload: Record<string, unknown>, sub: string } | { ok: false, reason: string }}
 */
export function verifyToken(token, publicKey, options = {}) {
  if (typeof token !== 'string') return { ok: false, reason: 'missing' };
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed' };
  const header = decodePart(parts[0]);
  const payload = decodePart(parts[1]);
  if (!header || !payload) return { ok: false, reason: 'malformed' };
  if (header.alg !== 'ES256') return { ok: false, reason: 'alg' };
  if (options.kid !== undefined && header.kid !== options.kid) return { ok: false, reason: 'kid' };
  const now = options.now ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= now) return { ok: false, reason: 'expired' };
  if (payload.nbf !== undefined && (typeof payload.nbf !== 'number' || payload.nbf > now)) return { ok: false, reason: 'nbf' };
  if (typeof payload.sub !== 'string' || payload.sub.length === 0) return { ok: false, reason: 'sub' };
  let signatureOk = false;
  try {
    signatureOk = verify(
      'sha256',
      Buffer.from(`${parts[0]}.${parts[1]}`),
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(parts[2], 'base64url'),
    );
  } catch {
    signatureOk = false;
  }
  if (!signatureOk) return { ok: false, reason: 'signature' };
  return { ok: true, payload, sub: payload.sub };
}
