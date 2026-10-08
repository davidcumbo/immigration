import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import {
  CART_COLLECTION_ROUTE,
  COLLECTION_NAME_MAX,
  MAX_SAVED_COLLECTIONS,
  SavedCollectionError,
  canCreateCollection,
  decodeCursor,
  encodeCursor,
  findCartCollection,
  keysetFilter,
  normalizeCollectionName,
  toSavedCollectionError,
  validateCollectionName,
} from './savedCollections';
import { queryKeys } from './queryKeys';

const MIGRATION = readSource('supabase/migrations/20260930090000_saved_collections.sql');
const CART_MIGRATION = readSource('supabase/migrations/20261007160000_market_listing_details_and_cart.sql');
const ID = '0f3c8a52-5a51-4d0e-9d5c-2a0b7d6c1e11';

describe('the cart', () => {
  it('is the one collection of kind cart, reached as /saved/cart', () => {
    expect(CART_COLLECTION_ROUTE).toBe('/saved/cart');
    const cart = { id: 'c2', name: 'Carrinho', kind: 'cart' as const };
    expect(findCartCollection([{ id: 'c1', name: 'Viagens', kind: 'custom' as const }, cart])).toBe(cart);
    expect(findCartCollection([{ id: 'c1', name: 'Carrinho', kind: 'custom' as const }])).toBeNull();
    expect(findCartCollection(undefined)).toBeNull();
  });

  it("is listed first by the read model and cannot be changed through the API role's UPDATE grant", () => {
    expect(CART_MIGRATION).toContain("order by (c.kind = 'cart') desc, c.created_at asc, c.id asc;");
    expect(CART_MIGRATION).toContain("check (kind in ('custom', 'cart'))");
    // The original grant (name, cover) stands: `kind` is deliberately not added to it.
    expect(CART_MIGRATION).not.toMatch(/grant update \([^)]*kind/);
  });

  it('is filled by an RPC that still catches the 20-collection cap', () => {
    expect(CART_MIGRATION).toContain("raise exception 'SAVED_COLLECTION_FORBIDDEN' using errcode = '42501';");
    expect(CART_MIGRATION).toContain("when sqlstate 'P0001' then");
  });
});

describe('the 20-collection cap', () => {
  it('is the owner number, and the database enforces the same one', () => {
    expect(MAX_SAVED_COLLECTIONS).toBe(20);
    expect(MIGRATION).toContain('>= 20 then');
    expect(MIGRATION).toContain("raise exception 'SAVED_COLLECTIONS_LIMIT'");
  });

  it('serialises concurrent creates, so two tabs cannot both make the 20th', () => {
    expect(MIGRATION).toContain("pg_advisory_xact_lock(hashtextextended('saved_collections:' || new.user_id::text, 0))");
  });

  it('lets the client offer "Nova coleção" only below the cap', () => {
    expect(canCreateCollection(new Array(19).fill(0))).toBe(true);
    expect(canCreateCollection(new Array(20).fill(0))).toBe(false);
    expect(canCreateCollection(undefined)).toBe(true);
  });
});

describe('collection names', () => {
  it('collapses whitespace the way the trigger does', () => {
    expect(normalizeCollectionName('  Viagens \n  2026 ')).toBe('Viagens 2026');
  });

  it('requires a name, caps it at 40 code points, and refuses a case-insensitive duplicate', () => {
    expect(COLLECTION_NAME_MAX).toBe(40);
    expect(MIGRATION).toContain('char_length(name) between 1 and 40');
    const existing = [{ id: 'a', name: 'Viagens' }];
    expect(validateCollectionName('   ', existing).problem).toBe('empty');
    expect(validateCollectionName('x'.repeat(41), existing).problem).toBe('tooLong');
    // 40 emoji are 80 UTF-16 units but 40 characters to Postgres — allowed.
    expect(validateCollectionName('🌍'.repeat(40), existing).problem).toBeNull();
    expect(validateCollectionName('VIAGENS', existing).problem).toBe('duplicate');
    // Renaming a collection to its own name is not a duplicate.
    expect(validateCollectionName('viagens', existing, 'a').problem).toBeNull();
  });
});

describe('keyset cursors', () => {
  it('round-trip, and reject anything that is not a timestamp and a uuid', () => {
    const cursor = encodeCursor('2026-09-30T10:00:00.123+00:00', ID);
    expect(decodeCursor(cursor)).toEqual({ at: '2026-09-30T10:00:00.123+00:00', id: ID });
    expect(decodeCursor('nonsense')).toBeNull();
    expect(decodeCursor(`2026-09-30|not-a-uuid`)).toBeNull();
    expect(decodeCursor(null)).toBeNull();
  });

  it('quote the timestamp inside the PostgREST logic tree', () => {
    expect(keysetFilter('created_at', 'id', { at: '2026-09-30T10:00:00+00:00', id: ID }))
      .toBe(`created_at.lt."2026-09-30T10:00:00+00:00",and(created_at.eq."2026-09-30T10:00:00+00:00",id.lt.${ID})`);
  });
});

describe('toSavedCollectionError', () => {
  it('maps the database and Worker answers onto what the UI can say', () => {
    expect(toSavedCollectionError({ code: 'P0001', message: 'SAVED_COLLECTIONS_LIMIT' }).code).toBe('LIMIT');
    expect(toSavedCollectionError({ code: '23505', message: 'duplicate key' }).code).toBe('DUPLICATE');
    expect(toSavedCollectionError({ code: '42501', message: 'SAVED_COLLECTION_FORBIDDEN' }).code).toBe('FORBIDDEN');
    // The Worker's compliance lock is a 423 carrying code FORBIDDEN: the status wins.
    expect(toSavedCollectionError({ status: 423, code: 'FORBIDDEN' }).code).toBe('LOCKED');
    expect(toSavedCollectionError({ status: 429, code: 'RATE_LIMITED' }).code).toBe('RATE_LIMITED');
    expect(toSavedCollectionError(new Error('boom')).code).toBe('UNKNOWN');
    const same = new SavedCollectionError('INVALID');
    expect(toSavedCollectionError(same)).toBe(same);
  });
});

describe('access rules in the migration', () => {
  it('keeps both tables fail-closed: RLS on, nothing for anon, own rows only', () => {
    expect(MIGRATION).toContain('alter table public.saved_collections enable row level security;');
    expect(MIGRATION).toContain('alter table public.saved_collection_items enable row level security;');
    expect(MIGRATION).toContain('revoke all on public.saved_collections from public, anon, authenticated;');
    expect(MIGRATION).toContain('revoke all on public.saved_collection_items from public, anon, authenticated;');
    expect(MIGRATION).toContain('grant update (name, cover_saved_item_id) on public.saved_collections to authenticated;');
    expect(MIGRATION.match(/user_id = \(select auth\.uid\(\)\)/g)?.length).toBeGreaterThanOrEqual(8);
  });

  it("checks a membership's collection and saved item belong to the same person", () => {
    expect(MIGRATION).toContain("raise exception 'SAVED_COLLECTION_FORBIDDEN'");
  });

  it('carries the compliance lock saved_items already has', () => {
    expect(MIGRATION).toContain('compliance_gate_insert_saved_collections');
    expect(MIGRATION).toContain('compliance_gate_insert_saved_collection_items');
  });

  it('reads the grid through an invoker function that anon cannot run', () => {
    expect(MIGRATION).toMatch(/function public\.list_saved_collections\(\)[\s\S]*security invoker/);
    expect(MIGRATION).toContain('revoke all on function public.list_saved_collections() from public, anon;');
  });
});

describe('query keys', () => {
  it("put the viewer right after the root, so one prefix refreshes all of a viewer's Guardados", () => {
    const prefix = queryKeys.savedItems.allForViewer('u1');
    for (const key of [
      queryKeys.savedItems.collections('u1'),
      queryKeys.savedItems.summary('u1'),
      queryKeys.savedItems.list('u1', 'all', 'posts'),
      queryKeys.savedItems.byIds('u1', ['b', 'a']),
      queryKeys.savedItems.members('u1', 'c1'),
      queryKeys.savedItems.entry('u1', 'post', 'p1'),
      queryKeys.savedItems.marketIds('u1'),
    ]) {
      expect(key.slice(0, prefix.length)).toEqual([...prefix]);
    }
    expect(queryKeys.savedItems.collections('u1')).not.toEqual(queryKeys.savedItems.collections('u2'));
  });

  it('order-insensitively key a set of ids', () => {
    expect(queryKeys.savedItems.byIds('u1', ['b', 'a'])).toEqual(queryKeys.savedItems.byIds('u1', ['a', 'b']));
  });
});
