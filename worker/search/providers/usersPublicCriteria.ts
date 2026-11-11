/**
 * Who may enter Algolia `users_public` (owner confirmation 2026-11-11).
 *
 * Cap: ALGOLIA_USERS_PUBLIC_CAP (20_000). Load-ramp soak accounts stay out forever —
 * they are real for Postgres capacity, not for the Free Algolia record budget.
 */

import { ALGOLIA_USERS_PUBLIC_CAP } from './types';

export const USERS_PUBLIC_SYNC = Object.freeze({
  cap: ALGOLIA_USERS_PUBLIC_CAP,
  /** SQL predicate fragment (profiles). */
  whereSql: `
    (p.email IS NULL OR p.email NOT LIKE 'load-ramp%@himmih.internal')
    AND coalesce(p.username, '') NOT LIKE 'load-ramp%'
    AND coalesce(p.username, '') NOT LIKE 'jwtprobe%'
    AND coalesce(p.full_name, '') NOT LIKE 'load-ramp%'
    AND NOT coalesce(p.is_banned, false)
    AND coalesce(p.status, 'active') = 'active'
    AND (p.deactivated_until IS NULL OR p.deactivated_until < now())
    AND nullif(btrim(coalesce(p.full_name, p.username, '')), '') IS NOT NULL
  `.replace(/\s+/g, ' ').trim(),
  /**
   * Engagement-first ordering via accompany graph (no denormalized followers_count column).
   * Sync jobs must ORDER BY this and LIMIT cap.
   */
  orderSql: `(select count(*)::int from public.user_follows uf where uf.followed_id = p.id) DESC, p.created_at DESC NULLS LAST, p.id ASC`,
  indexName: 'users_public',
  /** Fields that may leave Postgres toward Algolia — nothing else. */
  allowedFields: Object.freeze([
    'objectID',
    'name',
    'username',
    'bio',
    'country',
    'profession',
    'thumbnail',
    'link',
  ] as const),
  forbiddenFields: Object.freeze([
    'email', 'phone', 'address', 'document_id', 'case_id',
    'private_notes', 'financial_data', 'passport_data',
  ] as const),
});
