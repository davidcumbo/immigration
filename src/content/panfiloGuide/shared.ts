import type { GuideSection } from './types';

export const SECTION_IDS = ['what', 'problems', 'how', 'usage', 'limits'] as const;

export function buildSections(
  copy: Omit<GuideSection, 'id'>[],
  ids: readonly string[] = SECTION_IDS,
): GuideSection[] {
  return ids.map((id, index) => ({ id, ...copy[index] }));
}

/** Alias kept for extracted packs that still call sections(...). */
export const sections = buildSections;
