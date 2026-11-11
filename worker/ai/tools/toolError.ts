/** Shared tool refusal: unavailable / not_found / invalid. */
export class ToolError extends Error {
  constructor(readonly code: "unavailable" | "not_found" | "invalid", message: string) {
    super(message);
    this.name = "ToolError";
  }
}
