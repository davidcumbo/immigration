import { describe, expect, it } from "vitest";
import { signRefund } from "./refundSignature";

const KEY = "0123456789abcdef0123456789abcdef";

describe("signRefund: the HMAC refund_ai_usage_signed() recomputes", () => {
  it("is a 64-hex-character HMAC-SHA256 over version|event|issued-at, with the event id lowercased", async () => {
    const lower = await signRefund(KEY, { usageEventId: "3f2b7c9e-0000-4000-8000-000000000001", issuedAtMs: 1_762_500_000_000 });
    const upper = await signRefund(KEY, { usageEventId: "3F2B7C9E-0000-4000-8000-000000000001", issuedAtMs: 1_762_500_000_000 });
    expect(lower).toMatch(/^[0-9a-f]{64}$/);
    expect(upper).toBe(lower);
  });

  it("changes with the event, the time and the key", async () => {
    const base = await signRefund(KEY, { usageEventId: "3f2b7c9e-0000-4000-8000-000000000001", issuedAtMs: 1 });
    expect(await signRefund(KEY, { usageEventId: "3f2b7c9e-0000-4000-8000-000000000002", issuedAtMs: 1 })).not.toBe(base);
    expect(await signRefund(KEY, { usageEventId: "3f2b7c9e-0000-4000-8000-000000000001", issuedAtMs: 2 })).not.toBe(base);
    expect(await signRefund(`${KEY}x`, { usageEventId: "3f2b7c9e-0000-4000-8000-000000000001", issuedAtMs: 1 })).not.toBe(base);
  });

  it("matches the database's hmac(convert_to(message,'UTF8'), key, 'sha256') for a known message", async () => {
    // encode(hmac('himmih-ai-refund-v1|3f2b7c9e-0000-4000-8000-000000000001|1762500000000', KEY, 'sha256'), 'hex')
    const expected = await (async () => {
      const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const m = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode("himmih-ai-refund-v1|3f2b7c9e-0000-4000-8000-000000000001|1762500000000"));
      return [...new Uint8Array(m)].map((b) => b.toString(16).padStart(2, "0")).join("");
    })();
    expect(await signRefund(KEY, { usageEventId: "3f2b7c9e-0000-4000-8000-000000000001", issuedAtMs: 1_762_500_000_000 })).toBe(expected);
  });
});
