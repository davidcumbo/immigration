/**
 * Queued social desired-state toggles (like/stamp/save/follow/…).
 * The HTTP handler rate-limits and enqueues; socialConsumer.ts applies via
 * social_apply_desired_state. Message id is the idempotency key.
 */

export const SOCIAL_TOGGLE_KINDS = [
  'stamp',
  'repost',
  'save',
  'follow',
  'shortLike',
  'shortSave',
  'commentLike',
  'journeyCommentLike',
  'commentDislike',
  'journeyCommentDislike',
] as const;

export type SocialToggleKindMsg = (typeof SOCIAL_TOGGLE_KINDS)[number];

export interface SocialToggleMessageV1 {
  v: 1;
  kind: 'social.toggle';
  id: string;
  userId: string;
  toggle: SocialToggleKindMsg;
  entityId: string;
  desired: boolean;
  enqueuedAt: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isSocialToggleKind(value: unknown): value is SocialToggleKindMsg {
  return typeof value === 'string' && (SOCIAL_TOGGLE_KINDS as readonly string[]).includes(value);
}

export function isSocialToggleMessageV1(value: unknown): value is SocialToggleMessageV1 {
  if (!value || typeof value !== 'object') return false;
  const m = value as SocialToggleMessageV1;
  return (
    m.v === 1
    && m.kind === 'social.toggle'
    && typeof m.id === 'string' && UUID_RE.test(m.id)
    && typeof m.userId === 'string' && UUID_RE.test(m.userId)
    && isSocialToggleKind(m.toggle)
    && typeof m.entityId === 'string' && UUID_RE.test(m.entityId)
    && typeof m.desired === 'boolean'
    && typeof m.enqueuedAt === 'string'
  );
}

export function buildSocialToggleMessage(input: {
  userId: string;
  toggle: SocialToggleKindMsg;
  entityId: string;
  desired: boolean;
  newId?: () => string;
  now?: () => Date;
}): SocialToggleMessageV1 {
  return {
    v: 1,
    kind: 'social.toggle',
    id: (input.newId ?? (() => crypto.randomUUID()))(),
    userId: input.userId,
    toggle: input.toggle,
    entityId: input.entityId,
    desired: input.desired,
    enqueuedAt: (input.now ?? (() => new Date()))().toISOString(),
  };
}

/** RPC kind strings (lowercase, no camelCase). */
export function rpcKind(toggle: SocialToggleKindMsg): string {
  return toggle.toLowerCase();
}
