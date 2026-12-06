export type ProductEducationLang = 'pt' | 'en' | 'fr' | 'es' | 'sw';

/** Comparison / lookup table inside a formação section. */
export interface ProductEducationTable {
  caption: string;
  head: string[];
  rows: string[][];
}

export interface ProductEducationSection {
  id: string;
  heading: string;
  quote?: string;
  paragraphs: string[];
  /** Worked examples (calculations, walkthroughs). */
  examples?: string[];
  /** Compact comparison tables (plans, packs, name clarity). */
  tables?: ProductEducationTable[];
  items?: string[];
  alerts?: string[];
}

export interface ProductEducationGuide {
  title: string;
  heroTitle: string;
  seoDescription: string;
  intro: string;
  themeLabel: string;
  searchPlaceholder: string;
  filterThemes: string;
  filterAll: string;
  emptySearch: string;
  examplesLabel: string;
  a11yTextSize: string;
  sections: ProductEducationSection[];
}
