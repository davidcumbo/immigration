/**
 * The checks every scheduling parser shares (serviceCatalog, availability, bookings), so the
 * database's and the Worker's JSON is read one way everywhere. A shape the contract does not
 * promise throws an Error that names the parser and the key: a contract bug surfaces as an error,
 * never as half-data on screen.
 */

export type WireRecord = Record<string, unknown>;

export function isWireRecord(raw: unknown): raw is WireRecord {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw);
}

export function wireShapeError(parser: string, key: string): Error {
  return new Error(`${parser}: unexpected ${key}`);
}

/** The member of a fixed vocabulary the value names, or undefined: the caller decides what that means. */
export function wireOneOf<T extends string>(values: readonly T[], raw: unknown): T | undefined {
  return values.find((value) => value === raw);
}

export function isWireStringOrNull(raw: unknown): raw is string | null {
  return raw === null || typeof raw === 'string';
}

export function isWireStringListOrNull(raw: unknown): raw is string[] | null {
  return raw === null || (Array.isArray(raw) && raw.every((item) => typeof item === 'string'));
}

export function isWireBooleanOrNull(raw: unknown): raw is boolean | null {
  return raw === null || typeof raw === 'boolean';
}

export function isWireNumberOrNull(raw: unknown): raw is number | null {
  return raw === null || typeof raw === 'number';
}

export function isWireInteger(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isInteger(raw);
}

export function isWireIntegerOrNull(raw: unknown): raw is number | null {
  return raw === null || isWireInteger(raw);
}

/**
 * An instant as jsonb renders timestamptz. It stays a string: the clients parse it when they need
 * a time and never compare two of them as text.
 */
export function isWireInstant(raw: unknown): raw is string {
  return typeof raw === 'string' && Number.isFinite(Date.parse(raw));
}

export function isWireInstantOrNull(raw: unknown): raw is string | null {
  return raw === null || isWireInstant(raw);
}
