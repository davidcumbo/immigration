import { canonicalJson } from "./schema";

/**
 * Explicit confirmation for a consequential tool call (one that changes the member's plan).
 *
 * A write tool never runs on the model's say-so. The first call answers with a proposal: what
 * the tool would do (`summary`) and a token bound to THIS member, THIS tool and THESE exact
 * arguments, valid for ten minutes. Only a second call that carries the token — which the page
 * sends after the member pressed Confirm — runs the tool. The token is an HMAC over those parts,
 * so nothing is stored, nothing can be replayed for other arguments, and a token minted for one
 * account is worthless to another.
 *
 * `bound`: the facts the confirmation card shows besides the arguments (a booking's service,
 * price and time, read from the platform). They are signed too, so the member confirms exactly
 * what the card said: if the price or the service changed in the meantime, the token no longer
 * matches and the page asks again instead of booking something else.
 */

export const CONFIRMATION_TTL_MS = 10 * 60_000;

async function hmacHex(data: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function message(userId: string, tool: string, args: unknown, expiresAt: number, bound?: unknown): string {
  const parts = ["panfilo-tool-confirm-v1", userId.toLowerCase(), tool, String(expiresAt), canonicalJson(args)];
  // Absent for a tool with nothing beyond its arguments to show: those tokens are what they always were.
  if (bound !== undefined && bound !== null) parts.push(canonicalJson(bound));
  return parts.join("|");
}

const TOKEN_SHAPE = /^(\d{10,16})\.([0-9a-f]{64})$/;

/** A token that could be genuine: well formed and not expired — so nothing is read for a junk one. */
export function isConfirmationShape(token: unknown, now: number = Date.now()): boolean {
  if (typeof token !== "string") return false;
  const match = TOKEN_SHAPE.exec(token);
  if (!match) return false;
  const expiresAt = Number(match[1]);
  return Number.isFinite(expiresAt) && expiresAt > now && expiresAt <= now + CONFIRMATION_TTL_MS;
}

export interface Confirmation {
  token: string;
  expiresAt: number;
}

export async function mintConfirmation(secret: string, userId: string, tool: string, args: unknown, now: number = Date.now(), bound?: unknown): Promise<Confirmation> {
  const expiresAt = now + CONFIRMATION_TTL_MS;
  const mac = await hmacHex(message(userId, tool, args, expiresAt, bound), secret);
  return { token: `${expiresAt}.${mac}`, expiresAt };
}

/** True only for a token minted here for the same member, tool and arguments, and not yet expired. */
export async function verifyConfirmation(secret: string, token: unknown, userId: string, tool: string, args: unknown, now: number = Date.now(), bound?: unknown): Promise<boolean> {
  if (typeof token !== "string") return false;
  const match = TOKEN_SHAPE.exec(token);
  if (!match || !isConfirmationShape(token, now)) return false;
  const expiresAt = Number(match[1]);
  const expected = await hmacHex(message(userId, tool, args, expiresAt, bound), secret);
  return timingSafeEqual(expected, match[2]);
}
