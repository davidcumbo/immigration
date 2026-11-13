/** The conversation stays stable. Each queued answer gets its own id. */
export function queuedTurnIds(queued: { conversationId?: string; eventId?: string; clientMessageId?: string } | null): {
  conversationId: string;
  userMessageId: string;
  assistantMessageId: string;
} | null {
  if (!queued?.conversationId || !queued.eventId) return null;
  return {
    conversationId: queued.conversationId,
    userMessageId: queued.clientMessageId || queued.eventId,
    assistantMessageId: queued.eventId,
  };
}
export function runtimeAnswerText(type: string, data: unknown): string | null {
  if (type !== "agent_response" && type !== "approval_required") return null;
  if (!data || typeof data !== "object") return null;
  const text = (data as { text?: unknown }).text;
  return typeof text === "string" && text.trim() ? text : null;
}

export interface RuntimeRead {
  text: string;
  streamed: boolean;
  delta: string | null;
  done: boolean;
}

/** Token pieces append. The final event closes the turn and is shown only when no piece arrived.
 * Document work shares the case session and must not be read as the chat answer. */
export function applyRuntimeEvent(state: { text: string; streamed: boolean }, type: string, data: unknown): RuntimeRead {
  if (data && typeof data === "object" && (data as { lane?: unknown }).lane === "documents") {
    return { ...state, delta: null, done: false };
  }
  if (type === "agent_error") return { ...state, delta: null, done: true };
  if (!data || typeof data !== "object") return { ...state, delta: null, done: false };
  const raw = (data as { text?: unknown }).text;
  if ((type === "agent_response" || type === "approval_required") && (typeof raw !== "string" || !raw.trim())) {
    return { ...state, delta: null, done: true };
  }
  if (typeof raw !== "string" || !raw) return { ...state, delta: null, done: false };
  if (type === "token") {
    return { text: state.text + raw, streamed: true, delta: raw, done: false };
  }
  if (type !== "agent_response" && type !== "approval_required") {
    return { ...state, delta: null, done: false };
  }
  if (!raw.trim()) return { ...state, delta: null, done: false };
  if (state.streamed) return { ...state, delta: null, done: true };
  return { text: raw, streamed: false, delta: raw, done: true };
}
