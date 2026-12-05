import { capitalCoverSrc } from './geo/capitalCovers.generated';
import { countryByCode } from './geo/countries';
import { countryPagePath } from './countryPaths';
import { COIN_SYMBOL } from './panfiloCoins';
import { safeHref } from './safeUrl';
import { normalizeUserText } from './textSecurity';
import { getExternalVideoId } from './utils';

/**
 * What a row of `saved_items` is, and how to show it.
 *
 * One table holds every kind of thing a person can bookmark — a post, a Short, a job, a stay,
 * a group message, a direct message, a market product, a Destinos country — with exactly one target
 * column set per row (the `single_item_check` constraint). The Guardados page, its collections
 * and the "Guardar em" sheet all read it through this module, so the joined select and the way
 * a row becomes a tile exist once (they used to live inline in ProfilePage).
 */

export type SavedItemType = 'post' | 'short' | 'job' | 'accommodation' | 'message' | 'direct_message' | 'market_item' | 'country';

export const SAVED_ITEM_TYPES: readonly SavedItemType[] = [
  'post', 'short', 'job', 'accommodation', 'message', 'direct_message', 'market_item', 'country',
];

export function isSavedItemType(value: unknown): value is SavedItemType {
  return typeof value === 'string' && (SAVED_ITEM_TYPES as readonly string[]).includes(value);
}

/** The column that holds each type's target id. */
export const SAVED_TARGET_COLUMN: Record<SavedItemType, string> = {
  post: 'post_id',
  short: 'short_id',
  job: 'job_id',
  accommodation: 'accommodation_id',
  message: 'message_id',
  direct_message: 'direct_message_id',
  market_item: 'market_item_id',
  country: 'country_code',
};

/** A thing that can be saved, named by what it is rather than by its saved_items row. */
export interface SavedItemRef {
  type: SavedItemType;
  targetId: string;
}

/** The filter chips on the Guardados grid. A chip is a group of types, not always one. */
export const SAVED_FILTERS = ['all', 'posts', 'videos', 'products', 'jobs', 'stays', 'messages', 'destinations'] as const;
export type SavedFilter = (typeof SAVED_FILTERS)[number];

export const SAVED_FILTER_TYPES: Record<Exclude<SavedFilter, 'all'>, SavedItemType[]> = {
  posts: ['post'],
  videos: ['short'],
  products: ['market_item'],
  jobs: ['job'],
  stays: ['accommodation'],
  messages: ['message', 'direct_message'],
  destinations: ['country'],
};

export function isSavedFilter(value: unknown): value is SavedFilter {
  return typeof value === 'string' && (SAVED_FILTERS as readonly string[]).includes(value);
}

/**
 * The joined read. Every embed is filtered by that table's own RLS, so a post that was deleted,
 * hidden by a block or moderated away comes back as `null` and the tile says so — this never
 * widens what the viewer could already see.
 *
 * Each profile embed names its table AND its foreign key: the same key also reaches the
 * `profiles_private` view, and a bare `sender:sender_id(...)` is ambiguous between the two.
 */
export const SAVED_ITEM_SELECT = `
  id, item_type, created_at,
  post_id, short_id, job_id, accommodation_id, message_id, direct_message_id, market_item_id, country_code,
  post:posts(id, title, content, image_url, youtube_url, background_id,
    author:profiles!posts_author_id_fkey(full_name)),
  short:shorts(id, caption, poster_path),
  job:talent_jobs!saved_items_job_id_fkey(id, title, description, city, country_code),
  accommodation:accommodations(id, title, description, images, location_city, location_country),
  message:messages(id, group_id, body, text, image_url, media_url, type,
    sender:profiles!messages_sender_id_fkey(full_name)),
  direct_message:direct_messages(id, content, sender_id, receiver_id,
    sender:profiles!direct_messages_sender_id_fkey(full_name)),
  market_item:market_items(id, name, price, image, is_digital, status)
`;

/** The shape SAVED_ITEM_SELECT returns. Loose on purpose: embeds can be null or missing. */
export interface SavedItemRow {
  id: string;
  item_type: string;
  created_at: string;
  post_id?: string | null;
  short_id?: string | null;
  job_id?: string | null;
  accommodation_id?: string | null;
  message_id?: string | null;
  direct_message_id?: string | null;
  market_item_id?: string | null;
  country_code?: string | null;
  post?: any;
  short?: any;
  job?: any;
  accommodation?: any;
  message?: any;
  direct_message?: any;
  market_item?: any;
}

/** A saved item ready to draw. */
export interface SavedItemView {
  /** saved_items.id — what collections point at. */
  id: string;
  type: SavedItemType;
  targetId: string | null;
  createdAt: string;
  /** False when the content is gone or no longer visible to this viewer. */
  available: boolean;
  title: string;
  text: string;
  /** Who or where it is from: the author, the city. */
  context: string;
  /** A safe image URL for the tile, or ''. */
  image: string;
  /** A text post drawn on a Canvas background (resolved by the tile). */
  canvasId: string | null;
  /** A Short's poster key; the tile mints the signed URL. */
  shortPosterPath: string | null;
  /** Where tapping the tile goes, or null when there is nowhere better than a preview. */
  destination: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COUNTRY_CODE_RE = /^[A-Z]{2}$/;
const VIDEO_FILE_RE = /\.(mp4|webm|mov|m4v|m3u8)(\?|#|$)/i;

const ENTITIES: Record<string, string> = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&nbsp;': ' ',
};

/**
 * Rich post bodies are stored as HTML. A tile only ever needs the words, and React escapes
 * whatever it renders, so tags are dropped and the handful of common entities decoded —
 * nothing here is ever handed to innerHTML.
 */
export function toPlainText(value: unknown, maxLength = 600): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const text = String(value)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (entity) => ENTITIES[entity] ?? entity)
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return normalizeUserText(text, maxLength);
}

function first(...values: unknown[]): string {
  for (const value of values) {
    const text = toPlainText(value, 300);
    if (text) return text;
  }
  return '';
}

function safeImage(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || VIDEO_FILE_RE.test(value)) return '';
  return safeHref(value, { allowRelative: true }) || '';
}

function uuidOrNull(value: unknown): string | null {
  return typeof value === 'string' && UUID_RE.test(value) ? value : null;
}

export function savedTargetId(row: SavedItemRow): string | null {
  const type = isSavedItemType(row.item_type) ? row.item_type : null;
  if (!type) return null;
  const raw = (row as unknown as Record<string, unknown>)[SAVED_TARGET_COLUMN[type]];
  if (type === 'country') {
    return typeof raw === 'string' && COUNTRY_CODE_RE.test(raw.trim().toUpperCase())
      ? raw.trim().toUpperCase()
      : null;
  }
  return uuidOrNull(raw);
}

/** Turns one joined saved_items row into what a tile draws. `viewerId` picks a DM's other side. */
export function presentSavedItem(row: SavedItemRow, viewerId?: string | null): SavedItemView {
  if (!isSavedItemType(row.item_type)) {
    return {
      id: row.id,
      type: 'post',
      targetId: null,
      createdAt: row.created_at,
      available: false,
      title: '',
      text: '',
      context: '',
      image: '',
      canvasId: null,
      shortPosterPath: null,
      destination: null,
    };
  }
  const type = row.item_type;
  const targetId = savedTargetId(row);
  const base = {
    id: row.id,
    type,
    targetId,
    createdAt: row.created_at,
    canvasId: null as string | null,
    shortPosterPath: null as string | null,
  };

  switch (type) {
    case 'post': {
      const post = row.post;
      const videoId = post?.youtube_url ? getExternalVideoId(String(post.youtube_url)) : null;
      return {
        ...base,
        available: !!post,
        title: first(post?.title),
        text: toPlainText(post?.content),
        context: first(post?.author?.full_name),
        image: safeImage(post?.image_url)
          || (videoId ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg` : ''),
        canvasId: typeof post?.background_id === 'string' && post.background_id ? post.background_id : null,
        destination: targetId ? `/post/${targetId}` : null,
      };
    }
    case 'short': {
      const short = row.short;
      return {
        ...base,
        available: !!short,
        title: first(short?.caption),
        text: '',
        context: '',
        image: '',
        shortPosterPath: typeof short?.poster_path === 'string' ? short.poster_path : null,
        destination: targetId ? `/shorts/${targetId}` : null,
      };
    }
    case 'job': {
      const job = row.job;
      return {
        ...base,
        available: !!job,
        title: first(job?.title),
        text: toPlainText(job?.description),
        // HIMMIH Talent job: an open job only (RLS), so a closed one reads as unavailable.
        context: [first(job?.city), first(job?.country_code)].filter(Boolean).join(', '),
        image: '',
        destination: targetId ? `/jobs/${targetId}` : null,
      };
    }
    case 'accommodation': {
      const stay = row.accommodation;
      const photo = Array.isArray(stay?.images) ? stay.images.find((v: unknown) => typeof v === 'string') : '';
      return {
        ...base,
        available: !!stay,
        title: first(stay?.title),
        text: toPlainText(stay?.description),
        context: [first(stay?.location_city), first(stay?.location_country)].filter(Boolean).join(', '),
        image: safeImage(photo),
        destination: targetId ? `/accommodations/${targetId}` : null,
      };
    }
    case 'message': {
      const message = row.message;
      const groupId = uuidOrNull(message?.group_id);
      return {
        ...base,
        available: !!message,
        title: first(message?.sender?.full_name),
        text: first(message?.body, message?.text),
        context: '',
        image: safeImage(message?.image_url) || (message?.type === 'image' ? safeImage(message?.media_url) : ''),
        destination: groupId ? `/chat-group/${groupId}` : null,
      };
    }
    case 'direct_message': {
      const dm = row.direct_message;
      const other = uuidOrNull(dm?.sender_id === viewerId ? dm?.receiver_id : dm?.sender_id);
      return {
        ...base,
        available: !!dm,
        title: first(dm?.sender?.full_name),
        text: first(dm?.content),
        context: '',
        image: '',
        destination: other ? `/messages?type=user&id=${other}` : '/messages',
      };
    }
    case 'market_item': {
      // A market product (the "Carrinho" collection). RLS returns every product that was ever on
      // sale, so one that is paused, sold out or archived reads as unavailable by its status. The
      // tile shows the price in coins — what a purchase debits — so the embed needs no description
      // and this chunk, loaded by every signed-in session, carries no market vocabulary.
      const item = row.market_item;
      const price = Number(item?.price);
      const coins = item && Number.isFinite(price) ? `${COIN_SYMBOL} ${price.toFixed(1)}` : '';
      return {
        ...base,
        available: !!item && (item.status ?? 'active') === 'active',
        title: first(item?.name),
        text: coins,
        context: coins,
        image: safeImage(item?.image),
        destination: targetId ? `/market/${targetId}` : null,
      };
    }
    case 'country': {
      const code = targetId;
      const country = code ? countryByCode(code) : null;
      const title = country?.names.pt || country?.names.en || code || '';
      const cover = code ? capitalCoverSrc(code) : null;
      return {
        ...base,
        available: !!country,
        title,
        text: '',
        context: code || '',
        image: safeImage(cover),
        destination: code ? countryPagePath(code) : null,
      };
    }
  }
}
