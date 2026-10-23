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

function message(userId: string, tool: string, args: unknown, expiresAt: number): string {
  return ["panfilo-tool-confirm-v1", userId.toLowerCase(), tool, String(expiresAt), canonicalJson(args)].join("|");
}

export interface Confirmation {
  token: string;
  expiresAt: number;
}

export async function mintConfirmation(secret: string, userId: string, tool: string, args: unknown, now: number = Date.now()): Promise<Confirmation> {
  const expiresAt = now + CONFIRMATION_TTL_MS;
  const mac = await hmacHex(message(userId, tool, args, expiresAt), secret);
  return { token: `${expiresAt}.${mac}`, expiresAt };
}

/** True only for a token minted here for the same member, tool and arguments, and not yet expired. */
export async function verifyConfirmation(secret: string, token: unknown, userId: string, tool: string, args: unknown, now: number = Date.now()): Promise<boolean> {
  if (typeof token !== "string") return false;
  const match = /^(\d{10,16})\.([0-9a-f]{64})$/.exec(token);
  if (!match) return false;
  const expiresAt = Number(match[1]);
  if (!Number.isFinite(expiresAt) || expiresAt <= now || expiresAt > now + CONFIRMATION_TTL_MS) return false;
  const expected = await hmacHex(message(userId, tool, args, expiresAt), secret);
  return timingSafeEqual(expected, match[2]);
}
