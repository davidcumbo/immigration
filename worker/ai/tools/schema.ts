import { normalizeUserText } from "../../../src/lib/textSecurity";

/**
 * The input contract of every Panfilo.ai tool, in the subset of JSON Schema the model receives
 * (chat-completions function calling) and the Worker enforces before any tool runs.
 *
 * One schema, two uses: it is sent to the model as the function's `parameters`, and every call —
 * from the model or from the dashboard's own buttons — is validated against it here. Unknown
 * properties are refused (a tool never receives a field it did not declare), strings are cleaned
 * like every other user text (control and direction characters out, bounded), numbers are
 * finite and within their bounds, enums are exact.
 */

export interface StringSchema {
  type: "string";
  description?: string;
  minLength?: number;
  maxLength?: number;
  enum?: readonly string[];
  /** Anchored by the validator; keep it simple (an ISO code, a date). */
  pattern?: string;
}

export interface NumberSchema {
  type: "number" | "integer";
  description?: string;
  minimum?: number;
  maximum?: number;
}

export interface BooleanSchema {
  type: "boolean";
  description?: string;
}

export interface ArraySchema {
  type: "array";
  description?: string;
  items: Schema;
  minItems?: number;
  maxItems?: number;
}

export interface ObjectSchema {
  type: "object";
  description?: string;
  properties: Readonly<Record<string, Schema>>;
  required?: readonly string[];
}

export type Schema = StringSchema | NumberSchema | BooleanSchema | ArraySchema | ObjectSchema;

export type Validation<T = unknown> = { ok: true; value: T } | { ok: false; error: string };

const DEFAULT_MAX_STRING = 2_000;
const DEFAULT_MAX_ITEMS = 50;
/** Zero-width and format characters that hide inside a word (built from code points, as panfiloPlatform.ts does). */
const INVISIBLE = new RegExp(
  `[${[[0xad, 0xad], [0x200b, 0x200f], [0x2060, 0x2064], [0xfeff, 0xfeff]]
    .map(([from, to]) => `${String.fromCharCode(from)}-${String.fromCharCode(to)}`)
    .join("")}]`,
  "g",
);

function fail(path: string, message: string): Validation<never> {
  return { ok: false, error: `${path || "input"}: ${message}` };
}

/** Validates and cleans `value` against `schema`; the value returned is the one a tool may use. */
export function validateInput(schema: Schema, value: unknown, path = ""): Validation {
  switch (schema.type) {
    case "string": {
      if (typeof value !== "string") return fail(path, "must be text");
      const max = schema.maxLength ?? DEFAULT_MAX_STRING;
      // Cleaned with one character of room, so a value over the limit is refused, never cut; the
      // invisible characters (zero-width, soft hyphen, BOM) that normalizeUserText leaves are out too.
      const clean = normalizeUserText(value.replace(INVISIBLE, ""), max + 1).trim();
      if (clean.length < (schema.minLength ?? 0)) return fail(path, `must have at least ${schema.minLength ?? 0} characters`);
      if (clean.length > max) return fail(path, `must have at most ${max} characters`);
      if (schema.enum && !schema.enum.includes(clean)) return fail(path, `must be one of ${schema.enum.join(", ")}`);
      if (schema.pattern && !new RegExp(`^(?:${schema.pattern})$`).test(clean)) return fail(path, "has an invalid format");
      return { ok: true, value: clean };
    }
    case "number":
    case "integer": {
      if (typeof value !== "number" || !Number.isFinite(value)) return fail(path, "must be a number");
      if (schema.type === "integer" && !Number.isInteger(value)) return fail(path, "must be a whole number");
      if (schema.minimum !== undefined && value < schema.minimum) return fail(path, `must be at least ${schema.minimum}`);
      if (schema.maximum !== undefined && value > schema.maximum) return fail(path, `must be at most ${schema.maximum}`);
      return { ok: true, value };
    }
    case "boolean":
      return typeof value === "boolean" ? { ok: true, value } : fail(path, "must be true or false");
    case "array": {
      if (!Array.isArray(value)) return fail(path, "must be a list");
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        return fail(path, `must have at least ${schema.minItems} items`);
      }
      const max = schema.maxItems ?? DEFAULT_MAX_ITEMS;
      if (value.length > max) return fail(path, `must have at most ${max} items`);
      const items: unknown[] = [];
      for (let index = 0; index < value.length; index += 1) {
        const item = validateInput(schema.items, value[index], `${path}[${index}]`);
        if (!item.ok) return item;
        items.push(item.value);
      }
      return { ok: true, value: items };
    }
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return fail(path, "must be an object");
      const input = value as Record<string, unknown>;
      for (const key of Object.keys(input)) {
        if (!Object.prototype.hasOwnProperty.call(schema.properties, key)) return fail(path ? `${path}.${key}` : key, "is not a known field");
      }
      const out: Record<string, unknown> = {};
      for (const [key, property] of Object.entries(schema.properties)) {
        const present = input[key] !== undefined && input[key] !== null;
        if (!present) {
          if (schema.required?.includes(key)) return fail(path ? `${path}.${key}` : key, "is required");
          continue;
        }
        const checked = validateInput(property, input[key], path ? `${path}.${key}` : key);
        if (!checked.ok) return checked;
        out[key] = checked.value;
      }
      return { ok: true, value: out };
    }
    default:
      return fail(path, "unsupported schema");
  }
}

/** The schema as the model receives it (JSON Schema): the same object, read-only fields stripped. */
export function toJsonSchema(schema: Schema): Record<string, unknown> {
  switch (schema.type) {
    case "object":
      return {
        type: "object",
        ...(schema.description ? { description: schema.description } : {}),
        properties: Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => [key, toJsonSchema(value)])),
        ...(schema.required && schema.required.length > 0 ? { required: [...schema.required] } : {}),
        additionalProperties: false,
      };
    case "array":
      return { type: "array", ...(schema.description ? { description: schema.description } : {}), items: toJsonSchema(schema.items), ...(schema.maxItems ? { maxItems: schema.maxItems } : {}) };
    case "string":
      return {
        type: "string",
        ...(schema.description ? { description: schema.description } : {}),
        ...(schema.enum ? { enum: [...schema.enum] } : {}),
        ...(schema.maxLength ? { maxLength: schema.maxLength } : {}),
        ...(schema.pattern ? { pattern: `^(?:${schema.pattern})$` } : {}),
      };
    case "number":
    case "integer":
      return { type: schema.type, ...(schema.description ? { description: schema.description } : {}), ...(schema.minimum !== undefined ? { minimum: schema.minimum } : {}), ...(schema.maximum !== undefined ? { maximum: schema.maximum } : {}) };
    case "boolean":
      return { type: "boolean", ...(schema.description ? { description: schema.description } : {}) };
  }
}

/** JSON with keys in a fixed order at every depth: the same arguments always give the same text. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}
