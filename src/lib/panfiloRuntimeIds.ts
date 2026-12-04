/**
 * Pure conversation / thread id helpers shared by browser tests and the
 * Panfilo Worker runtime. Kept out of worker/ so the browser tsconfig never
 * pulls Durable Object / Queue types into the DOM typecheck.
 */

export function runtimeOwnsTurn(env: { PANFILO_RUNTIME?: string; PANFILO_AI_CHAT_QUEUE?: unknown }): boolean {
  return env.PANFILO_RUNTIME === 'on' && !!env.PANFILO_AI_CHAT_QUEUE;
}

export function threadIdFor(tenantId: string, caseId: string, conversationId: string): string {
  return `tenant:${tenantId}:case:${caseId}:thread:${conversationId}`;
}

/** One thread per member journey, not one thread per question. */
export function tripConversationId(userId: string): string {
  return `journey:${userId}`;
}

/** One thread per organization, not one thread per question. */
export function businessConversationId(orgId: string): string {
  return `biz:${orgId}`;
}
