import { describe, expect, it } from "vitest";
import { isPanfiloChatEventV1 } from "./types";

describe("PanfiloChatEventV1", () => {
  it("accepts a well-formed event", () => {
    expect(
      isPanfiloChatEventV1({
        version: 1,
        event_id: "11111111-1111-1111-1111-111111111111",
        tenant_id: "22222222-2222-2222-2222-222222222222",
        case_id: "33333333-3333-3333-3333-333333333333",
        user_id: "44444444-4444-4444-4444-444444444444",
        idempotency_key: "tenant:case:event",
        priority: "high",
        retry_count: 0,
        created_at: new Date().toISOString(),
        agent: "trip_agent",
        payload: {
          message: "What documents do I need?",
          conversation_id: "c1",
        },
      }),
    ).toBe(true);
  });

  it("rejects missing message", () => {
    expect(
      isPanfiloChatEventV1({
        version: 1,
        event_id: "11111111-1111-1111-1111-111111111111",
        tenant_id: "22222222-2222-2222-2222-222222222222",
        case_id: "33333333-3333-3333-3333-333333333333",
        user_id: "44444444-4444-4444-4444-444444444444",
        idempotency_key: "tenant:case:event",
        priority: "high",
        retry_count: 0,
        created_at: new Date().toISOString(),
        agent: "trip_agent",
        payload: { message: "", conversation_id: "c1" },
      }),
    ).toBe(false);
  });
});
