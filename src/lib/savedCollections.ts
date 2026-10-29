import { supabase } from './supabase';
import { socialApi } from './socialApi';
import { normalizeUserText } from './textSecurity';
import {
  SAVED_FILTER_TYPES,
  SAVED_ITEM_SELECT,
  SAVED_TARGET_COLUMN,
  type SavedFilter,
  type SavedItemRef,
  type SavedItemRow,
} from './savedItems';

/**
 * Guardados → coleções: the reads and writes behind the Saved page and the "Guardar em" sheet.
 *
 * The database is the authority on every rule here (migration 20260930090000): the 20-collection
 * cap, one name per person, the 40-character name, a cover that must be one of the collection's
 * own items, and that a collection can only ever hold its owner's saved items. The client checks
 * the same things first only so it can say so before a round trip.
 */

/** The owner's cap. Mirrored from `saved_collections_before_write`. */
export const MAX_SAVED_COLLECTIONS = 20;
/** Mirrored from the `saved_collections_name_length` check. */
export const COLLECTION_NAME_MAX = 40;
export const SAVED_PAGE_SIZE = 30;

/** 'cart' is the one collection the market fills by itself (migration 20261007160000). */
export type SavedCollectionKind = 'custom' | 'cart';

export interface SavedCollection {
  id: string;
  name: string;
  kind: SavedCollectionKind;
  coverSavedItemId: string | null;
  itemCount: number;
  /** The four most recent items, newest first — the tile's mosaic. */
  previewIds: string[];
  createdAt: string;
}

/** The route the market's cart button opens; SavedCollectionPage resolves it to the cart. */
export const CART_COLLECTION_ROUTE = '/saved/cart';
/** The buyer's orders in HIMMIH BUY, opened from inside the cart (the owner, 2026-10-29). */
export const MARKET_PURCHASES_ROUTE = '/market?view=purchases';

export function findCartCollection<T extends Pick<SavedCollection, 'kind'>>(collections: readonly T[] | undefined): T | null {
  return collections?.find((c) => c.kind === 'cart') ?? null;
}

export interface SavedSummary {
  count: number;
  previewIds: string[];
}

export interface SavedItemsPage {
  rows: SavedItemRow[];
  nextCursor: string | null;
}

/** Where a saved thing currently is. */
export interface SavedEntry {
  savedItemId: string;
  collectionIds: string[];
}

export type SavedCollectionErrorCode =
  | 'LIMIT' | 'DUPLICATE' | 'INVALID' | 'FORBIDDEN' | 'LOCKED' | 'RATE_LIMITED' | 'UNKNOWN';

export class SavedCollectionError extends Error {
  constructor(public readonly code: SavedCollectionErrorCode, message?: string) {
    super(message || code);
    this.name = 'SavedCollectionError';
  }
}

/** Maps a PostgREST/Postgres error onto what the UI can say about it. */
export function toSavedCollectionError(error: unknown): SavedCollectionError {
  if (error instanceof SavedCollectionError) return error;
  const err = (error ?? {}) as { code?: string; message?: string; status?: number };
  const message = String(err.message ?? '');
  if (message.includes('SAVED_COLLECTIONS_LIMIT')) return new SavedCollectionError('LIMIT', message);
  if (err.code === '23505') return new SavedCollectionError('DUPLICATE', message);
  if (err.code === '23514' || err.code === '22001' || err.code === '22023') return new SavedCollectionError('INVALID', message);
  // The Worker's save routes answer a compliance lock with 423 (code FORBIDDEN), so the status
  // is checked before the code.
  if (err.status === 423) return new SavedCollectionError('LOCKED', message);
  if (err.code === 'RATE_LIMITED' || err.status === 429) return new SavedCollectionError('RATE_LIMITED', message);
  if (err.code === '42501' || err.code === 'FORBIDDEN' || message.includes('SAVED_COLLECTION_FORBIDDEN')) {
    return new SavedCollectionError('FORBIDDEN', message);
  }
  return new SavedCollectionError('UNKNOWN', message);
}

// ── names ─────────────────────────────────────────────────────────────────────────────────

/** Same normalisation the database trigger applies: control characters out, whitespace collapsed. */
export function normalizeCollectionName(value: unknown): string {
  return normalizeUserText(value, 200).replace(/\s+/g, ' ').trim();
}

/** Counted in code points, as Postgres `char_length` counts them — not UTF-16 units. */
export function collectionNameLength(name: string): number {
  return Array.from(name).length;
}

export type CollectionNameProblem = 'empty' | 'tooLong' | 'duplicate';

export function validateCollectionName(
  value: unknown,
  existing: ReadonlyArray<Pick<SavedCollection, 'id' | 'name'>>,
  selfId?: string | null,
): { name: string; problem: CollectionNameProblem | null } {
  const name = normalizeCollectionName(value);
  if (!name) return { name, problem: 'empty' };
  if (collectionNameLength(name) > COLLECTION_NAME_MAX) return { name, problem: 'tooLong' };
  const lower = name.toLocaleLowerCase();
  if (existing.some((c) => c.id !== selfId && c.name.toLocaleLowerCase() === lower)) {
    return { name, problem: 'duplicate' };
  }
  return { name, problem: null };
}

export function canCreateCollection(collections: ReadonlyArray<unknown> | undefined): boolean {
  return (collections?.length ?? 0) < MAX_SAVED_COLLECTIONS;
}

// ── cursors ───────────────────────────────────────────────────────────────────────────────

/**
 * Keyset pagination: "older than (timestamp, id)". An offset would skip or repeat items as soon
 * as something is un-saved between two pages, which on this page is the common case.
 */
export function encodeCursor(at: string, id: string): string {
  return `${at}|${id}`;
}

export function decodeCursor(cursor: string | null | undefined): { at: string; id: string } | null {
  if (!cursor) return null;
  const split = cursor.lastIndexOf('|');
  if (split <= 0) return null;
  const at = cursor.slice(0, split);
  const id = cursor.slice(split + 1);
  if (Number.isNaN(Date.parse(at)) || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  return { at, id };
}

/** PostgREST `or=` filter for rows strictly after the cursor in (at desc, id desc) order. */
export function keysetFilter(atColumn: string, idColumn: string, cursor: { at: string; id: string }): string {
  // Timestamps carry ':' '.' '+', all meaningful in a logic tree — quote them.
  const at = `"${cursor.at.replace(/"/g, '')}"`;
  return `${atColumn}.lt.${at},and(${atColumn}.eq.${at},${idColumn}.lt.${cursor.id})`;
}

function filterTypes(filter: SavedFilter): string[] | null {
  return filter === 'all' ? null : SAVED_FILTER_TYPES[filter];
}

// ── reads ─────────────────────────────────────────────────────────────────────────────────

export async function fetchSavedCollections(): Promise<SavedCollection[]> {
  const { data, error } = await supabase.rpc('list_saved_collections');
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind === 'cart' ? 'cart' as const : 'custom' as const,
    coverSavedItemId: row.cover_saved_item_id ?? null,
    itemCount: Number(row.item_count) || 0,
    previewIds: Array.isArray(row.preview_saved_item_ids) ? row.preview_saved_item_ids : [],
    createdAt: row.created_at,
  }));
}

/** The market products in the viewer's cart, by product id — one bounded read for a whole grid. */
export async function fetchSavedMarketItemIds(viewerId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('saved_items')
    .select('market_item_id, saved_collection_items(collection:saved_collections(kind))')
    .eq('user_id', viewerId)
    .eq('item_type', 'market_item')
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw error;
  // What the cart holds, not every saved product: a product taken out of the cart (but kept
  // saved) or saved at the 20-collection cap is not "no carrinho", and the badge says so.
  const rows = (data ?? []) as unknown as Array<{
    market_item_id: string | null;
    saved_collection_items?: Array<{ collection?: { kind?: string | null } | null }> | null;
  }>;
  return rows
    .filter((row) => typeof row.market_item_id === 'string'
      && (row.saved_collection_items ?? []).some((membership) => membership.collection?.kind === 'cart'))
    .map((row) => row.market_item_id as string);
}

export async function fetchSavedSummary(viewerId: string): Promise<SavedSummary> {
  const { data, error, count } = await supabase
    .from('saved_items')
    .select('id', { count: 'exact' })
    .eq('user_id', viewerId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(4);
  if (error) throw error;
  return { count: count ?? 0, previewIds: (data ?? []).map((row) => row.id) };
}

/** One page of "Todos os guardados" or of one collection, newest first. */
export async function fetchSavedItemsPage(params: {
  viewerId: string;
  collectionId: string | null;
  filter: SavedFilter;
  cursor: string | null;
}): Promise<SavedItemsPage> {
  const { viewerId, collectionId, filter } = params;
  const cursor = decodeCursor(params.cursor);
  const types = filterTypes(filter);

  if (!collectionId) {
    let query = supabase
      .from('saved_items')
      .select(SAVED_ITEM_SELECT)
      .eq('user_id', viewerId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(SAVED_PAGE_SIZE);
    if (types) query = query.in('item_type', types);
    if (cursor) query = query.or(keysetFilter('created_at', 'id', cursor));
    const { data, error } = await query;
    if (error) throw error;
    const rows = (data ?? []) as unknown as SavedItemRow[];
    const last = rows[rows.length - 1];
    return {
      rows,
      nextCursor: rows.length === SAVED_PAGE_SIZE && last ? encodeCursor(last.created_at, last.id) : null,
    };
  }

  // A collection is ordered by when each item was ADDED to it, not when it was saved.
  let query = supabase
    .from('saved_collection_items')
    .select(`added_at, saved_item_id, saved_item:saved_items!inner(${SAVED_ITEM_SELECT})`)
    .eq('collection_id', collectionId)
    .order('added_at', { ascending: false })
    .order('saved_item_id', { ascending: false })
    .limit(SAVED_PAGE_SIZE);
  if (types) query = query.in('saved_item.item_type', types);
  if (cursor) query = query.or(keysetFilter('added_at', 'saved_item_id', cursor));
  const { data, error } = await query;
  if (error) throw error;
  const members = (data ?? []) as unknown as Array<{ added_at: string; saved_item_id: string; saved_item: SavedItemRow | null }>;
  const last = members[members.length - 1];
  return {
    rows: members.map((m) => m.saved_item).filter((row): row is SavedItemRow => !!row),
    nextCursor: members.length === SAVED_PAGE_SIZE && last ? encodeCursor(last.added_at, last.saved_item_id) : null,
  };
}

/** The rows behind a set of mosaics, in one request. */
export async function fetchSavedItemsByIds(ids: readonly string[]): Promise<SavedItemRow[]> {
  const unique = Array.from(new Set(ids));
  if (unique.length === 0) return [];
  const { data, error } = await supabase.from('saved_items').select(SAVED_ITEM_SELECT).in('id', unique);
  if (error) throw error;
  return (data ?? []) as unknown as SavedItemRow[];
}

/** Which saved items a collection already holds — ids only, for the "Adicionar itens" picker. */
export async function fetchCollectionMemberIds(collectionId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('saved_collection_items')
    .select('saved_item_id')
    .eq('collection_id', collectionId)
    .limit(5000);
  if (error) throw error;
  return (data ?? []).map((row) => row.saved_item_id);
}

export async function fetchSavedEntry(viewerId: string, ref: SavedItemRef): Promise<SavedEntry | null> {
  const { data, error } = await supabase
    .from('saved_items')
    .select('id, saved_collection_items(collection_id)')
    .eq('user_id', viewerId)
    .eq('item_type', ref.type)
    .eq(SAVED_TARGET_COLUMN[ref.type] as 'post_id', ref.targetId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const members = (data as { saved_collection_items?: Array<{ collection_id: string }> }).saved_collection_items ?? [];
  return { savedItemId: data.id, collectionIds: members.map((m) => m.collection_id) };
}

// ── writes ────────────────────────────────────────────────────────────────────────────────

/**
 * Makes sure the thing is saved and returns its row. Posts and Shorts save through the Worker's
 * rate-limited routes, exactly as their bookmark buttons do; the other types have always written
 * saved_items directly, under the same RLS and compliance policies.
 */
export async function ensureSaved(viewerId: string, ref: SavedItemRef): Promise<SavedEntry> {
  const existing = await fetchSavedEntry(viewerId, ref);
  if (existing) return existing;

  try {
    if (ref.type === 'post') {
      await socialApi.save(ref.targetId, true);
    } else if (ref.type === 'short') {
      await socialApi.shortSave(ref.targetId, true);
    } else {
      const { error } = await supabase
        .from('saved_items')
        .insert({ user_id: viewerId, item_type: ref.type, [SAVED_TARGET_COLUMN[ref.type]]: ref.targetId });
      if (error && error.code !== '23505') throw error;
    }
  } catch (error) {
    throw toSavedCollectionError(error);
  }

  const saved = await fetchSavedEntry(viewerId, ref);
  if (!saved) throw new SavedCollectionError('UNKNOWN');
  return saved;
}

export async function createCollection(name: string): Promise<SavedCollection> {
  const { data, error } = await supabase
    .from('saved_collections')
    .insert({ name })
    .select('id, name, cover_saved_item_id, created_at')
    .single();
  if (error) throw toSavedCollectionError(error);
  return {
    id: data.id,
    name: data.name,
    kind: 'custom',
    coverSavedItemId: data.cover_saved_item_id,
    itemCount: 0,
    previewIds: [],
    createdAt: data.created_at,
  };
}

/**
 * Saves a market product and puts it in the cart — one round trip (`save_market_item`). The
 * cart is created on the first product, named `cartName` in the viewer's language; when the
 * person already has 20 collections the product is saved and `collectionId` comes back null.
 */
export async function saveMarketItem(itemId: string, cartName: string): Promise<{ savedItemId: string; collectionId: string | null }> {
  const { data, error } = await supabase.rpc('save_market_item', { p_item_id: itemId, p_cart_name: cartName });
  if (error) throw toSavedCollectionError(error);
  const result = (data ?? {}) as { saved_item_id?: string; collection_id?: string | null };
  if (!result.saved_item_id) throw new SavedCollectionError('UNKNOWN');
  return { savedItemId: result.saved_item_id, collectionId: result.collection_id ?? null };
}

/** Un-saves a market product: the row goes, and with it its place in the cart (FK cascade). */
export async function unsaveMarketItem(viewerId: string, itemId: string): Promise<void> {
  const { error } = await supabase
    .from('saved_items')
    .delete()
    .eq('user_id', viewerId)
    .eq('item_type', 'market_item')
    .eq('market_item_id', itemId);
  if (error) throw toSavedCollectionError(error);
}

export async function renameCollection(collectionId: string, name: string): Promise<void> {
  const { error } = await supabase.from('saved_collections').update({ name }).eq('id', collectionId);
  if (error) throw toSavedCollectionError(error);
}

export async function setCollectionCover(collectionId: string, savedItemId: string | null): Promise<void> {
  const { error } = await supabase
    .from('saved_collections')
    .update({ cover_saved_item_id: savedItemId })
    .eq('id', collectionId);
  if (error) throw toSavedCollectionError(error);
}

/** Deletes the collection only; every item in it stays saved. */
export async function deleteCollection(collectionId: string): Promise<void> {
  const { error } = await supabase.from('saved_collections').delete().eq('id', collectionId);
  if (error) throw toSavedCollectionError(error);
}

/** Adds saved items to a collection. Items already in it are left alone, not an error. */
export async function addToCollection(collectionId: string, savedItemIds: readonly string[]): Promise<void> {
  const unique = Array.from(new Set(savedItemIds));
  if (unique.length === 0) return;
  const { error } = await supabase
    .from('saved_collection_items')
    .upsert(
      unique.map((savedItemId) => ({ collection_id: collectionId, saved_item_id: savedItemId })),
      { onConflict: 'collection_id,saved_item_id', ignoreDuplicates: true },
    );
  if (error) throw toSavedCollectionError(error);
}

export async function removeFromCollection(collectionId: string, savedItemIds: readonly string[]): Promise<void> {
  if (savedItemIds.length === 0) return;
  const { error } = await supabase
    .from('saved_collection_items')
    .delete()
    .eq('collection_id', collectionId)
    .in('saved_item_id', Array.from(new Set(savedItemIds)));
  if (error) throw toSavedCollectionError(error);
}

/** Un-saves: the rows go, and with them every collection membership (FK cascade). */
export async function unsaveItems(viewerId: string, savedItemIds: readonly string[]): Promise<void> {
  if (savedItemIds.length === 0) return;
  const { error } = await supabase
    .from('saved_items')
    .delete()
    .eq('user_id', viewerId)
    .in('id', Array.from(new Set(savedItemIds)));
  if (error) throw toSavedCollectionError(error);
}
