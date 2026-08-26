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

export function getActiveAiRequest<T = unknown>(key: string): Promise<T> | null {
  return (activeAiRequests.get(key)?.promise as Promise<T> | undefined) ?? null;
}

export function hasActiveAiRequest(key: string): boolean {
  return activeAiRequests.has(key);
}

/** Explicit actions (restart/change mode) may cancel an answer. Route changes do not. */
export function cancelAiRequest(key: string): void {
  activeAiRequests.get(key)?.controller.abort();
}