/**
 * The first-shape fingerprint of a webhook body (worker/billing/payments/).
 *
 * HandyPay documents the envelope of an event (`id`, `type`, `created`, `data`) and nothing inside
 * `data`, so the first real deliveries settle what it holds. To learn that without ever storing a body —
 * which can carry an e-mail and a name — the event store keeps a fingerprint instead: the KEY PATHS and
 * the VALUE TYPES, never a value and never the content of a string. A fingerprint can leak nothing a
 * payload had, because it is built from nothing a payload said except how it is shaped; even the keys are
 * normalised, so a hostile sender cannot smuggle text through them.
 *
 *   `data.object.amount_total:number`, `data.object.metadata.order_id:string`, `id:string`
 *
 * Arrays are `path[]` with the union of the element types (`items[]:number|string`, or the elements'
 * own paths when they are objects). Nothing here touches a Worker global: it is pure.
 */

const TYPES = ['string', 'number', 'boolean', 'null', 'object', 'array'] as const;
type ShapeType = (typeof TYPES)[number];

/** Past this depth a container is recorded as itself, not walked. */
const MAX_DEPTH = 8;
const MAX_PATHS = 300;
/** The column holds 16 000 bytes of jsonb; the serialised array stays under this. */
const MAX_SERIALISED_CHARS = 14_000;
const MAX_KEY_CHARS = 40;
/** A body is capped at 256 KiB, but a body of 200 000 empty keys must not cost 200 000 steps. */
const MAX_NODES = 5_000;
const ROOT = '$';
const UNSAFE_KEY_CHARS = /[^A-Za-z0-9_-]/g;

function typeOf(value: unknown): ShapeType {
  if (typeof value === 'string') return 'string';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'object' && value !== null) return 'object';
  return 'null';
}

/** A key as it may appear in a path: only [A-Za-z0-9_-], at most MAX_KEY_CHARS long, never empty. */
function cleanKey(key: string): string {
  const cleaned = key.replace(UNSAFE_KEY_CHARS, '_').slice(0, MAX_KEY_CHARS);
  return cleaned === '' ? '_' : cleaned;
}

const joined = (parent: string, key: string): string => (parent === '' ? key : `${parent}.${key}`);

/**
 * `path:type` entries, sorted, for every leaf of `parsed` (an empty object or array, and a container
 * beyond MAX_DEPTH, count as leaves of their own type). At most MAX_PATHS entries and MAX_SERIALISED_CHARS
 * characters once serialised; what does not fit is dropped from the end of the sorted list.
 */
export function shapeFingerprint(parsed: unknown): string[] {
  const entries = new Set<string>();
  let nodes = 0;

  /** Records a leaf, or the union of leaf types an array's elements share at `path`. */
  function walk(value: unknown, path: string, depth: number, arrayTypes: Set<ShapeType> | null): void {
    nodes += 1;
    const type = typeOf(value);
    if (Array.isArray(value) && depth < MAX_DEPTH && value.length > 0) {
      const elementPath = `${path === '' ? ROOT : path}[]`;
      const types = new Set<ShapeType>();
      for (const element of value) {
        if (nodes >= MAX_NODES) break;
        walk(element, elementPath, depth + 1, types);
      }
      if (types.size > 0) entries.add(`${elementPath}:${TYPES.filter((candidate) => types.has(candidate)).join('|')}`);
      return;
    }
    if (type === 'object' && depth < MAX_DEPTH && typeof value === 'object' && value !== null && Object.keys(value).length > 0) {
      // Sorted, so that when the node budget cuts the walk short it cuts at the same place whatever order the sender used.
      for (const key of Object.keys(value).sort()) {
        if (nodes >= MAX_NODES) break;
        walk(Reflect.get(value, key), joined(path, cleanKey(key)), depth + 1, null);
      }
      return;
    }
    if (arrayTypes !== null) arrayTypes.add(type);
    else entries.add(`${path === '' ? ROOT : path}:${type}`);
  }

  walk(parsed, '', 0, null);

  const sorted = [...entries].sort().slice(0, MAX_PATHS);
  const kept: string[] = [];
  let size = 2; // the brackets of the serialised array
  for (const entry of sorted) {
    size += entry.length + 3; // two quotes and a comma
    if (size > MAX_SERIALISED_CHARS) break;
    kept.push(entry);
  }
  return kept;
}
