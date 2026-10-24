/**
 * The categories a specialist may choose, as translation keys — the vocabulary the screens
 * offer and translate with t(key). Shared by the registration (pages/RegisterBusinessPage.tsx)
 * and the "Especialista" group of /profile/edit, which is why the list lives here and not in
 * either page. The database (specialist_register, specialist_update) checks the shape of a key
 * and how many there are, not membership in this list. A key added here needs its four
 * translations and a regenerated search_business_category_terms (node
 * scripts/generate-search-category-terms.mjs, pasted into a new migration — its test fails until
 * then); worker/specialists/matching.ts KIND_CATEGORIES decides whether Panfilo matches it.
 */
export const SPECIALIST_CATEGORIES: readonly string[] = [
  'lawyer',
  'consultant',
  'travelAgency',
  'mentorshipCategory',
  'education',
  'realEstate',
  'translation',
  'taxAdvisor',
  'recruitment',
  'insurance',
  'logistics',
  'healthAndWellness',
  'relocation',
  'legalAdvisory',
  'visaSpecialist',
  'itServices',
  'accounting',
  'marketing',
  'investments',
  'digitalNomads',
  'internationalTaxation',
  'doubleTaxation',
  'expatFinances',
  'bankAccounts',
  'expatCoaching',
  'culturalIntegration',
  'psychologicalSupport',
  'expatConcierge',
  'networking',
  'internationalCareer',
  'localEmployability',
  'spouseSupport',
  'internationalBusiness',
  'housingRelocation',
  'temporaryRental',
  'homeSetup',
  'internationalSchools',
  'childcare',
  'internationalInsurance',
  'healthSystems',
  'internationalMoving',
  'petRelocation',
  'storage',
  'citizenship',
  'goldenVisa',
  'compliance',
  'remoteWork',
  'coworking',
  'digitalTools',
  'immigrationAutomation',
  'lifestylePlanning',
  'diversityInclusion',
];

/** As many as a page may hold — the database refuses more (invalid_categories). */
export const SPECIALIST_CATEGORIES_MAX = 5;
