export type CreatorEducationLang = 'pt' | 'en' | 'fr' | 'es' | 'sw';

export interface CreatorEducationSection {
  id: string;
  heading: string;
  /** Short professional takeaway shown as a citation under the theme title. */
  quote: string;
  paragraphs: string[];
  items?: string[];
  /**
   * Red warning lines (platform error tone). Use for trust / report / legal
   * liability alerts that must stay visible in every look.
   */
  alerts?: string[];
}

export interface CreatorEducationGuide {
  title: string;
  /** Large H1 under the page chrome — SEO primary title. */
  heroTitle: string;
  /** Meta description / Open Graph (plain text, no ** marks). */
  seoDescription: string;
  intro: string;
  themeLabel: string;
  searchPlaceholder: string;
  filterThemes: string;
  filterAll: string;
  emptySearch: string;
  sections: CreatorEducationSection[];
  ctaPanfilo: string;
  ctaBusiness: string;
  ctaAds: string;
  ctaServices: string;
  ctaSchedule: string;
}
