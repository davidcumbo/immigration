/** One line from the AI runtime's queue stream. Tokens are forwarded before the result. */
export type RuntimeLine =
  | { kind: "token"; text: string; index: number }
  | { kind: "result"; payload: Record<string, unknown> }
  | { kind: "error"; retryable: boolean }
  | { kind: "ignore" };

export function readRuntimeLine(line: string): RuntimeLine {
  const trimmed = line.trim();
  if (!trimmed) return { kind: "ignore" };
  let item: unknown;
  try {
    item = JSON.parse(trimmed);
  } catch {
    return { kind: "error", retryable: true };
  }
  if (!item || typeof item !== "object") return { kind: "error", retryable: true };
  const record = item as { type?: unknown; text?: unknown; index?: unknown; payload?: unknown; retryable?: unknown };
  if (record.type === "token" && typeof record.text === "string" && record.text) {
    return { kind: "token", text: record.text, index: typeof record.index === "number" ? record.index : 0 };
  }
  if (record.type === "result" && record.payload && typeof record.payload === "object") {
    return { kind: "result", payload: record.payload as Record<string, unknown> };
  }
  if (record.type === "error") return { kind: "error", retryable: record.retryable !== false };
  return { kind: "ignore" };
}
