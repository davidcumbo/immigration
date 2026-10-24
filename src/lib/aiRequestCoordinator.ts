type ActiveAiRequest<T = unknown> = {
  promise: Promise<T>;
  controller: AbortController;
};

const activeAiRequests = new Map<string, ActiveAiRequest>();

/**
 * Starts one durable in-browser AI request per logical conversation. Requests are
 * intentionally independent from route components, so SPA navigation does not
 * cancel an answer that the user already submitted.
 */
export function startAiRequest<T>(
  key: string,
  runner: (signal: AbortSignal) => Promise<T>,
): { started: boolean; promise: Promise<T> } {
  const existing = activeAiRequests.get(key) as ActiveAiRequest<T> | undefined;
  if (existing) return { started: false, promise: existing.promise };

  const controller = new AbortController();
  const promise = runner(controller.signal).finally(() => {
    const current = activeAiRequests.get(key);
    if (current?.promise === promise) activeAiRequests.delete(key);
  });

  activeAiRequests.set(key, { promise, controller });
  return { started: true, promise };
}

export function hasActiveAiRequest(key: string): boolean {
  return activeAiRequests.has(key);
}

/** Whether any answer is on its way: a page reload now would lose it (deployFreshness waits). */
export function hasAnyActiveAiRequest(): boolean {
  return activeAiRequests.size > 0;
}

/**
 * Explicit actions (restart/change mode) may cancel an answer. Route changes do not. The
 * conversation is free for its next request at once, while the cancelled one winds down.
 */
export function cancelAiRequest(key: string): void {
  const active = activeAiRequests.get(key);
  if (!active) return;
  activeAiRequests.delete(key);
  active.controller.abort();
}
