/**
 * Creator explorer — Worker only (no browser database calls).
 */

import { freshAccessToken } from './freshAccessToken';
import { platformUrl } from './platform';
import { safeHref } from './safeUrl';
import { normalizeUserText } from './textSecurity';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CREATOR_EXPLORER_LIMIT = 12;
/** Max items drawn in each content column (articles / posts / videos / Shorts). */
export const CREATOR_EXPLORER_COLUMN_LIMIT = 5;

export interface CreatorExplorerCreator {
  id: string;
  businessId: string;
  fullName: string;
  username: string;
  avatarUrl: string | null;
  isVerified: boolean;
  bookingCount: number;
  companionCount: number;
  contentViews: number;
}

export interface CreatorExplorerContent {
  id: string;
  kind: 'post' | 'short' | 'article' | 'video';
  title: string;
  content: string | null;
  imageUrl: string | null;
  videoUrl: string | null;
  backgroundId: string | null;
  textAlign: string | null;
  verticalAlign: string | null;
  /** Short cover paths (token-gated). */
  posterPath: string | null;
  thumbnailPath: string | null;
  /** Article slug for /blog/:slug. */
  slug: string | null;
  recommendYesCount: number;
  engagementScore: number;
  viewsCount: number;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar: string | null;
}

export interface CreatorExplorerPayload {
  creators: CreatorExplorerCreator[];
  content: CreatorExplorerContent[];
}

function empty(): CreatorExplorerPayload {
  return { creators: [], content: [] };
}

function nonNegInt(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

export function normalizeCreatorExplorer(payload: unknown): CreatorExplorerPayload {
  const body = payload && typeof payload === 'object' ? payload as Record<string, unknown> : null;
  const creatorsRaw = Array.isArray(body?.creators) ? body!.creators : [];
  const contentRaw = Array.isArray(body?.content) ? body!.content : [];

  const creators: CreatorExplorerCreator[] = [];
  const seenCreators = new Set<string>();
  for (const entry of creatorsRaw) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.id !== 'string' || !UUID.test(row.id) || seenCreators.has(row.id.toLowerCase())) continue;
    const businessRaw = row.business_id ?? row.businessId;
    if (typeof businessRaw !== 'string' || !UUID.test(businessRaw)) continue;
    const avatarRaw = row.avatar_url ?? row.avatarUrl;
    const avatarUrl = typeof avatarRaw === 'string'
      ? (safeHref(avatarRaw, { allowRelative: true }) ?? null)
      : null;
    seenCreators.add(row.id.toLowerCase());
    creators.push({
      id: row.id.toLowerCase(),
      businessId: businessRaw.toLowerCase(),
      fullName: normalizeUserText(
        typeof (row.full_name ?? row.fullName) === 'string' ? String(row.full_name ?? row.fullName) : '',
        120,
      ).trim() || '—',
      username: normalizeUserText(typeof row.username === 'string' ? row.username : '', 64).trim(),
      avatarUrl,
      isVerified: (row.is_verified ?? row.isVerified) === true,
      bookingCount: nonNegInt(row.booking_count ?? row.bookingCount),
      companionCount: nonNegInt(row.companion_count ?? row.companionCount),
      contentViews: nonNegInt(row.content_views ?? row.contentViews),
    });
  }

  const content: CreatorExplorerContent[] = [];
  const seenContent = new Set<string>();
  for (const entry of contentRaw) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.id !== 'string' || !UUID.test(row.id)) continue;
    const kind = row.kind === 'short' ? 'short'
      : row.kind === 'post' ? 'post'
      : row.kind === 'article' ? 'article'
      : row.kind === 'video' ? 'video'
      : null;
    if (!kind) continue;
    const key = `${kind}:${row.id.toLowerCase()}`;
    if (seenContent.has(key)) continue;
    const authorRaw = row.author_id ?? row.authorId;
    if (typeof authorRaw !== 'string' || !UUID.test(authorRaw)) continue;
    const imageRaw = row.image_url ?? row.imageUrl;
    const videoRaw = row.video_url ?? row.videoUrl;
    const avatarRaw = row.author_avatar ?? row.authorAvatar;
    const contentRawText = row.content;
    const backgroundRaw = row.background_id ?? row.backgroundId;
    const posterRaw = row.poster_path ?? row.posterPath;
    const thumbRaw = row.thumbnail_path ?? row.thumbnailPath;
    const textAlignRaw = row.text_align ?? row.textAlign;
    const verticalAlignRaw = row.vertical_align ?? row.verticalAlign;
    const slugRaw = row.slug;
    // Articles need a slug to open /blog/:slug — drop incomplete rows.
    if (kind === 'article' && (typeof slugRaw !== 'string' || !slugRaw.trim())) continue;
    seenContent.add(key);
    content.push({
      id: row.id.toLowerCase(),
      kind,
      title: normalizeUserText(
        typeof row.title === 'string' ? row.title : '',
        120,
      ).trim() || '—',
      content: typeof contentRawText === 'string'
        ? normalizeUserText(contentRawText, 180).trim() || null
        : null,
      imageUrl: typeof imageRaw === 'string' ? (safeHref(imageRaw, { allowRelative: true }) ?? null) : null,
      videoUrl: typeof videoRaw === 'string' ? (safeHref(videoRaw, { allowRelative: true }) ?? null) : null,
      backgroundId: typeof backgroundRaw === 'string' && backgroundRaw.trim()
        ? backgroundRaw.trim().slice(0, 120)
        : null,
      textAlign: typeof textAlignRaw === 'string' ? textAlignRaw.trim().slice(0, 16) : null,
      verticalAlign: typeof verticalAlignRaw === 'string' ? verticalAlignRaw.trim().slice(0, 16) : null,
      posterPath: typeof posterRaw === 'string' && posterRaw.trim() ? posterRaw.trim().slice(0, 512) : null,
      thumbnailPath: typeof thumbRaw === 'string' && thumbRaw.trim() ? thumbRaw.trim().slice(0, 512) : null,
      slug: typeof slugRaw === 'string' && slugRaw.trim() ? slugRaw.trim().slice(0, 160) : null,
      recommendYesCount: nonNegInt(row.recommend_yes_count ?? row.recommendYesCount),
      engagementScore: nonNegInt(row.engagement_score ?? row.engagementScore),
      viewsCount: nonNegInt(row.views_count ?? row.viewsCount),
      authorId: authorRaw.toLowerCase(),
      authorName: normalizeUserText(
        typeof (row.author_name ?? row.authorName) === 'string' ? String(row.author_name ?? row.authorName) : '',
        120,
      ).trim() || '—',
      authorUsername: normalizeUserText(
        typeof (row.author_username ?? row.authorUsername) === 'string'
          ? String(row.author_username ?? row.authorUsername)
          : '',
        64,
      ).trim(),
      authorAvatar: typeof avatarRaw === 'string' ? (safeHref(avatarRaw, { allowRelative: true }) ?? null) : null,
    });
  }

  return { creators, content };
}

export async function fetchCreatorExplorer(
  viewerId: string | undefined,
  limit = CREATOR_EXPLORER_LIMIT,
): Promise<CreatorExplorerPayload> {
  if (!viewerId) return empty();
  try {
    const token = await freshAccessToken(viewerId);
    if (!token) return empty();
    const response = await fetch(
      platformUrl(`/api/feed/creator-explorer?limit=${Math.max(1, Math.min(24, Math.trunc(limit) || 12))}`),
      { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } },
    );
    if (!response.ok) return empty();
    return normalizeCreatorExplorer(await response.json());
  } catch {
    return empty();
  }
}
