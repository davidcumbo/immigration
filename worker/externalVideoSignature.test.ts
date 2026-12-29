import { describe, expect, it } from "vitest";
import { signExternalVideoCheck } from "./externalVideoSignature";

const KEY = "test-only-signing-key-0123456789abcdef0123456789";

describe("signExternalVideoCheck", () => {
  it("matches the database hmac for a known check", async () => {
    const signature = await signExternalVideoCheck(KEY, {
      userId: "00000000-0000-4000-8000-00000000A201",
      videoId: "abcdefghijk",
      issuedAtMs: 1_700_000_000_000,
    });
    expect(signature).toBe("e99b98bf06b17a36615ea32be85ba5d82535a3e522fc2b53475cdb9ab97cafb3");
    const again = await signExternalVideoCheck(KEY, {
      userId: "00000000-0000-4000-8000-00000000a201",
      videoId: "abcdefghijk",
      issuedAtMs: 1_700_000_000_000,
    });
    expect(again).toBe(signature);
  });
});
