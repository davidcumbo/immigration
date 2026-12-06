export type ProductEducationLang = 'pt' | 'en' | 'fr' | 'es' | 'sw';

export interface ProductEducationSection {
  id: string;
  heading: string;
  quote?: string;
  paragraphs: string[];
  /** Worked examples (calculations, walkthroughs). */
  examples?: string[];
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
