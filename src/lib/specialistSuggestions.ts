import { normalizeUserText } from './textSecurity';
import { safeHref } from './safeUrl';
import type { RecItem } from './recommendations/types';
import type { SuggestedPerson } from './peopleSuggestions';

export const SPECIALIST_SUGGESTIONS_LIMIT = 12;

function normalizeProofAvatars(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    const href = typeof entry === 'string'
      ? safeHref(entry, { allowRelative: true })
      : null;
    if (href && !out.includes(href)) out.push(href);
    if (out.length >= 3) break;
  }
  return out;
}

export type SuggestedSpecialistPerson = SuggestedPerson & {
  businessId: string;
  categoryLabel?: string;
};

/**
 * Maps the specialists recommendation surface into the shared suggestion card shape.
 * `id` is the owner (profile link); `businessId` is the page (booking + dismiss).
 */
export function normalizeSpecialistSuggestions(
  items: RecItem[],
  viewerId: string,
  bookedProofLabel: (count: number) => string,
  specialistFallback: string,
): SuggestedSpecialistPerson[] {
  const seen = new Set<string>();
  return items.flatMap((item) => {
    if (!item.id || !item.display || seen.has(item.id)) return [];
    const ownerId = normalizeUserText(String(item.display.ownerId ?? ''), 80).trim();
    if (!ownerId || ownerId === viewerId) return [];
    seen.add(item.id);
    const name = normalizeUserText(String(item.display.name ?? ''), 120).trim()
      || specialistFallback;
    const category = normalizeUserText(String(item.display.category ?? ''), 120).trim();
    const proofAvatars = normalizeProofAvatars(item.display.proofAvatars);
    const proofCountRaw = Number(item.display.proofCount);
    const proofCount = Number.isFinite(proofCountRaw)
      ? Math.max(0, Math.floor(proofCountRaw))
      : proofAvatars.length;
    const hasProof = proofCount > 0 && proofAvatars.length > 0;
    return [{
      id: ownerId,
      businessId: item.id,
      name,
      avatarUrl: safeHref(item.display.logoUrl, { allowRelative: true }),
      reason: item.reason,
      proofCount: hasProof ? proofCount : 0,
      proofAvatars: hasProof ? proofAvatars : [],
      proofLabel: hasProof ? bookedProofLabel(proofCount) : undefined,
      reasonLabel: hasProof ? undefined : (category || specialistFallback),
      categoryLabel: category || undefined,
    }];
  });
}
