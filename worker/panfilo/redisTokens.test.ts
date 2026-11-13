import { describe, expect, it, vi } from "vitest";
import { drainThreadTokens, threadIdFromEvent } from "./redisTokens";

describe("redis token drain", () => {
  it("builds the same thread id the runtime publishes under", () => {
    expect(threadIdFromEvent({
      tenant_id: "t1",
      case_id: "c1",
      conversation_id: "journey:u1",
    })).toBe("tenant:t1:case:c1:thread:journey:u1");
  });

  it("returns nothing when Redis is not configured", async () => {
    const fetchImpl = vi.fn();
    expect(await drainThreadTokens({}, "tenant:t:case:c:thread:1", 8, fetchImpl)).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("LPOPs the edge list and keeps only token events", async () => {
    const payload = JSON.stringify({
      channel: "panfilo:tenant:t:case:c:thread:1",
      event: { type: "token", index: 2, text: "olá" },
    });
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify([
      { result: payload },
      { result: null },
      { result: JSON.stringify({ channel: "x", event: { type: "started" } }) },
    ]), { status: 200 }));
    const pieces = await drainThreadTokens(
      { UPSTASH_REDIS_REST_URL: "https://redis.example", UPSTASH_REDIS_REST_TOKEN: "tok" },
      "tenant:t:case:c:thread:1",
      3,
      fetchImpl,
    );
    expect(pieces).toEqual([{ text: "olá", index: 2 }]);
    expect(fetchImpl.mock.calls[0][0]).toBe("https://redis.example/pipeline");
    const body = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body));
    expect(body[0]).toEqual(["LPOP", "panfilo:tok:tenant:t:case:c:thread:1"]);
    expect(body).toHaveLength(3);
  });
});
