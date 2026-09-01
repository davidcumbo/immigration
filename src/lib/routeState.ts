/** Bounded memory-only route UI state. Server data stays in TanStack Query. */
export const ROUTE_STATE_MAX_ENTRIES = 32;
export const ROUTE_STATE_TTL_MS = 30 * 60_000;

export type RouteStateOwner = string | null | undefined;
export type SafeRouteValue =
  | string | number | boolean | null
  | SafeRouteValue[]
  | { [key: string]: SafeRouteValue };

interface Entry {
  updatedAt: number;
  scroll?: { x: number; y: number };
  ui: Record<string, SafeRouteValue>;
}

const entries = new Map<string, Entry>();
const safeField = /^[a-zA-Z0-9:_-]{1,80}$/;

/** Only same-origin application paths may become state keys. */
export function normalizeRouteStatePath(path: string): string | null {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return null;
  if (path.length > 512 || /[\u0000-\u001f]/.test(path)) return null;
  return path;
}

function entryKey(owner: RouteStateOwner, route: string): string | null {
  const safeRoute = normalizeRouteStatePath(route);
  return safeRoute ? (owner || 'anonymous') + '\u0000' + safeRoute : null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Clone bounded JSON values while rejecting prototypes and injection keys. */
export function toSafeRouteValue(value: unknown, depth = 0): SafeRouteValue | undefined {
  if (depth > 4) return undefined;
  if (value === null) return null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string') return value.slice(0, 2_000);
  if (Array.isArray(value)) {
    if (value.length > 40) return undefined;
    const result: SafeRouteValue[] = [];
    for (const item of value) {
      const safe = toSafeRouteValue(item, depth + 1);
      if (safe === undefined) return undefined;
      result.push(safe);
    }
    return result;
  }
  if (!isPlainObject(value) || Object.keys(value).length > 40) return undefined;
  const result = Object.create(null) as Record<string, SafeRouteValue>;
  for (const [key, item] of Object.entries(value)) {
    if (!safeField.test(key) || ['__proto__', 'constructor', 'prototype'].includes(key)) return undefined;
    const safe = toSafeRouteValue(item, depth + 1);
    if (safe === undefined) return undefined;
    result[key] = safe;
  }
  return result;
}

function prune(now = Date.now()): void {
  for (const [key, entry] of entries) {
    if (now - entry.updatedAt > ROUTE_STATE_TTL_MS) entries.delete(key);
  }
  while (entries.size > ROUTE_STATE_MAX_ENTRIES) {
    const oldest = entries.keys().next().value as string | undefined;
    if (!oldest) break;
    entries.delete(oldest);
  }
}

function access(owner: RouteStateOwner, route: string, create: boolean): Entry | null {
  const key = entryKey(owner, route);
  if (!key) return null;
  prune();
  let entry = entries.get(key);
  if (!entry && create) entry = { updatedAt: Date.now(), ui: Object.create(null) };
  if (!entry) return null;
  entries.delete(key);
  entry.updatedAt = Date.now();
  entries.set(key, entry);
  prune();
  return entry;
}

export function setRouteScroll(owner: RouteStateOwner, route: string, x: number, y: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const entry = access(owner, route, true);
  if (entry) entry.scroll = { x: Math.max(0, x), y: Math.max(0, y) };
}

export function getRouteScroll(owner: RouteStateOwner, route: string): { x: number; y: number } | null {
  const scroll = access(owner, route, false)?.scroll;
  return scroll ? { ...scroll } : null;
}

export function setRouteUiState(owner: RouteStateOwner, route: string, field: string, value: unknown): boolean {
  if (!safeField.test(field)) return false;
  const safe = toSafeRouteValue(value);
  if (safe === undefined) return false;
  const entry = access(owner, route, true);
  if (!entry) return false;
  entry.ui[field] = safe;
  return true;
}

export function getRouteUiState(owner: RouteStateOwner, route: string, field: string): SafeRouteValue | undefined {
  return access(owner, route, false)?.ui[field];
}

/** Called on logout and account switch. */
export function clearRouteState(): void {
  entries.clear();
}

export const __testing = { size: () => entries.size, prune };
