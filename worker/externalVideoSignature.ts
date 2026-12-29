/**
 * The Worker's proof that an external video check is its own doing.
 *
 * A member who could record the check with only their token could store a watch link
 * the Worker never confirmed. The database recomputes this HMAC with the Vault copy of
 * AI_REVIEW_SIGNING_KEY and accepts it for five minutes. The member's token still names
 * who the check belongs to.
 */
export const EXTERNAL_VIDEO_SIGNATURE_VERSION = "himmih-external-video-v1";

export async function signExternalVideoCheck(
  key: string,
  parts: { userId: string; videoId: string; issuedAtMs: number },
): Promise<string> {
  const message = [
    EXTERNAL_VIDEO_SIGNATURE_VERSION,
    parts.userId.toLowerCase(),
    parts.videoId,
    String(parts.issuedAtMs),
  ].join("|");
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(message));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
