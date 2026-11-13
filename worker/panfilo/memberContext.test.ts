import { describe, expect, it, vi } from "vitest";
import { contextForQueue, memberContextSnapshot } from "./memberContext";

describe("member context for the queue", () => {
  it("takes a short journey picture as the member and drops contact fields", async () => {
    const rpc = vi.fn(async () => ({
      ok: true,
      data: { destination: "PT", email: "a@b.c", tasks: [{ title: "Passport", phone: "123" }] },
    }));
    const select = vi.fn(async () => ({
      ok: true,
      data: [{ full_name: "Ana", bio: "Hi", interests: ["visa"], email: "a@b.c" }],
    }));
    const snapshot = await memberContextSnapshot(rpc, select);
    expect(snapshot?.profile).toMatchObject({ full_name: "Ana", bio: "Hi" });
    expect(JSON.stringify(snapshot)).not.toContain("@");
    expect(JSON.stringify(snapshot)).not.toContain("123");
    expect(contextForQueue(snapshot)?.display_name).toBe("Ana");
  });

  it("returns nothing when the member has no journey and no profile", async () => {
    const snapshot = await memberContextSnapshot(
      async () => ({ ok: false, data: null }),
      async () => ({ ok: true, data: [] }),
    );
    expect(snapshot).toBeNull();
    expect(contextForQueue(null)).toBeUndefined();
  });
});
