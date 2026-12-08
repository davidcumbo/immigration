import type { CreatorEducationSection } from './types';

export const SECTION_IDS = [
  'start',
  'companions',
  'bookings',
  'platform',
  'services',
  'mentoring',
  'engagement',
  'article_recs',
  'external_videos',
  'rules',
  'panfilo',
  'business',
  'ads',
] as const;

export function buildSections(
  copy: Omit<CreatorEducationSection, 'id'>[],
): CreatorEducationSection[] {
  return SECTION_IDS.map((id, index) => ({ id, ...copy[index] }));
}
