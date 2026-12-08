export type GuideLang = 'pt' | 'en' | 'fr' | 'es' | 'sw';

export interface GuideSection {
  id: string;
  heading: string;
  /** Short professional takeaway under the theme title. */
  quote?: string;
  paragraphs: string[];
  items?: string[];
}

export interface PanfiloGuide {
  kicker: string;
  title: string;
  heroTitle: string;
  intro: string;
  themeLabel: string;
  searchPlaceholder: string;
  filterThemes: string;
  filterAll: string;
  emptySearch: string;
  sections: GuideSection[];
  start: string;
  credits: string;
}
