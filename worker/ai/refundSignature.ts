/**
 * The Worker's proof that an AI usage refund is its own doing.
 *
 * refund_ai_usage() used to be executable by every signed-in member, who could hand back any of their
 * own successful usages and never run out of allowance. It is closed to clients since
 * 20261107150000_security_emergency_lockdown. The Worker refunds a usage it charged for a call that then
 * failed upstream through refund_ai_usage_signed(), which recomputes this HMAC with the Vault copy of
 * AI_REVIEW_SIGNING_KEY (the key the document reviews and assessments already use) and accepts it for
 * five minutes. The member's own token still names the member: the function refunds only that member's
 * event, so the signature proves the Worker asked, and the token proves who is refunded.
 */
export const REFUND_SIGNATURE_VERSION = "himmih-ai-refund-v1";

export async function signRefund(key: string, parts: { usageEventId: string; issuedAtMs: number }): Promise<string> {
  const message = [REFUND_SIGNATURE_VERSION, parts.usageEventId.toLowerCase(), String(parts.issuedAtMs)].join("|");
  const cryptoKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(message));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
