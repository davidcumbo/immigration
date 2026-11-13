import { describe, expect, it } from "vitest";
import { applyRuntimeEvent, queuedTurnIds, runtimeAnswerText } from "./assistantRuntime";
import { businessConversationId, runtimeOwnsTurn, threadIdFor, tripConversationId } from "../../worker/panfilo/runtimeTurn";

describe("100k assistant runtime", () => {
  it("keeps a stable thread id and stays off until the queue is bound", () => {
    expect(threadIdFor("t", "c", "chat")).toBe("tenant:t:case:c:thread:chat");
    expect(tripConversationId("user-1")).toBe("journey:user-1");
    expect(businessConversationId("org-1")).toBe("biz:org-1");
    expect(runtimeOwnsTurn({ PANFILO_RUNTIME: "on" })).toBe(false);
    expect(runtimeOwnsTurn({ PANFILO_RUNTIME: "on", PANFILO_AI_CHAT_QUEUE: {} })).toBe(true);
  });

  it("reads only the answer text the session published", () => {
    expect(runtimeAnswerText("agent_response", { text: "Olá" })).toBe("Olá");
    expect(runtimeAnswerText("message_queued", { text: "Olá" })).toBeNull();
    expect(runtimeAnswerText("agent_response", { text: "  " })).toBeNull();
  });

  it("appends token pieces and does not repeat them in the final event", () => {
    const first = applyRuntimeEvent({ text: "", streamed: false }, "token", { text: "Olá" });
    const second = applyRuntimeEvent(first, "token", { text: " mundo" });
    const done = applyRuntimeEvent(second, "agent_response", { text: "Olá mundo" });
    expect(second.text).toBe("Olá mundo");
    expect(done.done).toBe(true);
    expect(done.delta).toBeNull();
    const onlyFinal = applyRuntimeEvent({ text: "", streamed: false }, "agent_response", { text: "Olá" });
    expect(onlyFinal.delta).toBe("Olá");
    expect(onlyFinal.done).toBe(true);
    const failed = applyRuntimeEvent({ text: "", streamed: false }, "agent_error", { text: null, lane: "chat" });
    expect(failed.done).toBe(true);
    expect(failed.text).toBe("");
    const document = applyRuntimeEvent({ text: "Olá", streamed: true }, "agent_error", { lane: "documents" });
    expect(document.done).toBe(false);
    expect(document.text).toBe("Olá");
    const documentToken = applyRuntimeEvent({ text: "Olá", streamed: true }, "token", { text: " ficheiro", lane: "documents" });
    expect(documentToken.text).toBe("Olá");
    expect(documentToken.delta).toBeNull();
    const earlier = queuedTurnIds({ conversationId: "journey:user", eventId: "11111111-1111-4111-8111-111111111111", clientMessageId: "22222222-2222-4222-8222-222222222222" });
    const later = queuedTurnIds({ conversationId: "journey:user", eventId: "33333333-3333-4333-8333-333333333333", clientMessageId: "44444444-4444-4444-8444-444444444444" });
    expect(earlier?.conversationId).toBe(later?.conversationId);
    expect(earlier?.assistantMessageId).not.toBe(later?.assistantMessageId);
    expect(earlier?.userMessageId).toBe("22222222-2222-4222-8222-222222222222");
    expect(queuedTurnIds({ conversationId: "journey:user" })).toBeNull();
    const blank = applyRuntimeEvent({ text: "", streamed: false }, "agent_response", { text: null });
    expect(blank.done).toBe(true);
  });
});
