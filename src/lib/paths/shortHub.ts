/**
 * The Paths hub of one Short — client half of `GET /api/paths/short-hub`
 * (worker/cache/shortHub.ts holds the server half and the reasons it is cacheable).
 *
 * LOAD DISCIPLINE (owner, 2026-10-06: "os paths só são carregados quando abram e devem ter
 * um cache muito forte"). Scrolling Shorts never reaches this file: ShortCard asks for a hub
 * only at the first pixel of a deliberate sideways pull or a press on the Compass button.
 * After that the same Short's hub is answered, in order, by: React Query's memory (30 min
 * fresh), the browser's HTTP cache (`private, max-age=900`), the Worker's shared cache (one
 * day per Short, for every viewer), and only then Postgres — one indexed query.
 *
 * Everything in a response is treated as untrusted: unknown types are dropped, links must be
 * same-origin paths, and text is rendered as text (React escapes it), never as HTML.
 */

import { accommodationsLink, jobsLink } from './deepLinks';
import { COMMUNITIES_PATH } from '../communityRoutes';
import { platformUrl } from '../platform';

export const SHORT_HUB_TYPES = [
  'job', 'business', 'service', 'accommodation', 'community_group',
  'blog_post', 'post', 'event', 'scholarship', 'short',
] as const;
export type ShortHubType = (typeof SHORT_HUB_TYPES)[number];

export type ShortHubWhy = 'destination' | 'origin' | 'semantic' | 'terms' | 'topic' | 'popular';

export interface ShortHubItem {
  t: ShortHubType;
  id: string;
  title: string;
  link: string;
  summary?: string;
  category?: string;
  country?: string;
  city?: string;
  thumbnail?: string;
  why?: ShortHubWhy;
  /** Lower-case ISO code of a community group's members' country of origin. */
  origin?: string;
}

export interface ShortHubSection { key: ShortHubType; items: ShortHubItem[] }

export interface ShortHubPath {
  path: {
    id: string; slug: string; type: string; title_pt: string; title_en?: string | null;
    icon?: string | null; destination_country?: string | null;
    destination_city?: string | null; industry?: string | null;
  };
  stages?: Array<{ slug: string; title_pt: string; title_en?: string | null }>;
  match?: string;
}

export interface ShortHub {
  found: boolean;
  /** Where the relation comes from: the video itself, only its publisher, or nothing (latest). */
  basis?: 'video' | 'publisher' | 'popular';
  context?: {
    destination?: { id: string; name: string; iso2?: string | null; from?: 'video' | 'publisher'; link?: string } | null;
    origin?: { id: string; name: string; iso2?: string | null } | null;
    city?: string | null;
    topics?: string[];
    publisher_topics?: string[];
  };
  path?: ShortHubPath | null;
  publisher?: { id: string; name: string; logo?: string | null; category?: string | null; verified?: boolean; link: string } | null;
  sections?: ShortHubSection[];
}

const TYPE_SET = new Set<string>(SHORT_HUB_TYPES);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Same-origin path only: "/jobs/…", never "//evil", "javascript:" or an absolute URL. */
export function isInternalPath(value: unknown): value is string {
  return typeof value === 'string'
    && value.length <= 400
    && value.startsWith('/')
    && !value.startsWith('//')
    && !value.includes('\\')
    && !/[\u0000-\u001f]/.test(value);
}

/** Only https images (the CSP allows nothing else anyway); anything else is dropped. */
export function safeThumbnail(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 1000) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

const text = (value: unknown, max: number): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;

function sanitizeItem(raw: unknown): ShortHubItem | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const item = raw as Record<string, unknown>;
  const title = text(item.title, 160);
  if (typeof item.t !== 'string' || !TYPE_SET.has(item.t)) return null;
  if (typeof item.id !== 'string' || !UUID_RE.test(item.id)) return null;
  if (!title || !isInternalPath(item.link)) return null;
  return {
    t: item.t as ShortHubType,
    id: item.id,
    title,
    link: item.link,
    summary: text(item.summary, 160),
    category: text(item.category, 60),
    country: text(item.country, 60),
    city: text(item.city, 60),
    thumbnail: safeThumbnail(item.thumbnail),
    why: typeof item.why === 'string' ? (item.why as ShortHubWhy) : undefined,
    origin: typeof item.origin === 'string' && /^[a-z]{2}$/.test(item.origin) ? item.origin : undefined,
  };
}

/** Validates and narrows a response. Anything malformed becomes `{ found: false }`. */
export function sanitizeShortHub(raw: unknown): ShortHub {
  if (typeof raw !== 'object' || raw === null) return { found: false };
  const hub = raw as Record<string, unknown>;
  if (hub.found !== true) return { found: false };

  const sections: ShortHubSection[] = [];
  if (Array.isArray(hub.sections)) {
    for (const rawSection of hub.sections) {
      const section = rawSection as Record<string, unknown>;
      if (typeof section?.key !== 'string' || !TYPE_SET.has(section.key) || !Array.isArray(section.items)) continue;
      const items = section.items.map(sanitizeItem).filter((i): i is ShortHubItem => i !== null && i.t === section.key);
      if (items.length > 0) sections.push({ key: section.key as ShortHubType, items });
    }
  }

  const publisherRaw = hub.publisher as Record<string, unknown> | null | undefined;
  const publisher = publisherRaw && typeof publisherRaw.id === 'string' && UUID_RE.test(publisherRaw.id)
    && text(publisherRaw.name, 80) && isInternalPath(publisherRaw.link)
    ? {
        id: publisherRaw.id,
        name: text(publisherRaw.name, 80) as string,
        logo: safeThumbnail(publisherRaw.logo) ?? null,
        category: text(publisherRaw.category, 60) ?? null,
        verified: publisherRaw.verified === true,
        link: publisherRaw.link,
      }
    : null;

  const pathRaw = hub.path as ShortHubPath | null | undefined;
  const path = pathRaw?.path && typeof pathRaw.path.slug === 'string' && /^[a-z0-9-]{1,120}$/.test(pathRaw.path.slug)
    ? pathRaw
    : null;

  const basis = hub.basis === 'video' || hub.basis === 'publisher' || hub.basis === 'popular' ? hub.basis : 'popular';

  return {
    found: true,
    basis,
    context: (hub.context && typeof hub.context === 'object') ? hub.context as ShortHub['context'] : {},
    path,
    publisher,
    sections,
  };
}

/** What a click on an item teaches the intent layer — the existing signal vocabulary. */
export function signalForItem(type: ShortHubType):
  'job_view' | 'accommodation_view' | 'specialist_view' | 'community_view' | 'event_view' | 'related_click' {
  switch (type) {
    case 'job': return 'job_view';
    case 'accommodation': return 'accommodation_view';
    case 'business':
    case 'service': return 'specialist_view';
    case 'community_group': return 'community_view';
    case 'event': return 'event_view';
    default: return 'related_click';
  }
}

/**
 * "Ver todos" destination per section — the module's own list page, carrying the
 * destination only where that page really filters on it (deepLinks.ts, honesty rule).
 */
export function sectionHref(type: ShortHubType, destination?: string | null, city?: string | null): string | null {
  const context = { country: destination ?? null, city: city ?? null };
  switch (type) {
    case 'job': return jobsLink(context);
    case 'business':
    case 'service': return '/specialists';
    case 'accommodation': return accommodationsLink(context);
    // Groups are always shown inside their community, on the Comunidade page.
    case 'community_group': return COMMUNITIES_PATH;
    case 'blog_post': return '/blog';
    case 'event': return '/eventos';
    case 'scholarship': return '/statistics';
    default: return null;
  }
}

const inFlight = new Map<string, Promise<ShortHub | null>>();

/** `null` = could not load (offline, 5xx, rate limited) — distinct from "nothing related". */
export function fetchShortHub(shortId: string, accessToken: string): Promise<ShortHub | null> {
  if (!UUID_RE.test(shortId)) return Promise.resolve({ found: false });
  const key = `${shortId}:${accessToken}`;
  const existing = inFlight.get(key);
  if (existing) return existing;

  const request = (async (): Promise<ShortHub | null> => {
    try {
      const response = await fetch(platformUrl(`/api/paths/short-hub?id=${encodeURIComponent(shortId.toLowerCase())}`), {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) return null;
      return sanitizeShortHub(await response.json());
    } catch {
      return null;
    }
  })();

  inFlight.set(key, request);
  void request.finally(() => inFlight.delete(key));
  return request;
}
