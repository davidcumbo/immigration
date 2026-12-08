/**
 * Central language registry for HIMMIH.
 *
 * Availability:
 *   - available — human dictionary shipped; selectable
 *   - in_progress — translation work started; not selectable
 *   - planned — listed for product roadmap; not selectable
 *
 * Only `available` entries may appear in switchers. Changing availability is a
 * deliberate registry edit (the admin-central control for this surface).
 */

export type TextDirection = 'ltr' | 'rtl';

export type LanguageAvailability = 'available' | 'in_progress' | 'planned';

export type LanguageRegistryEntry = {
  /** Locale id used in code, storage, and profiles.preferred_language. */
  id: string;
  /** Name in the language itself. */
  nativeName: string;
  /** English label for staff / docs. */
  englishName: string;
  direction: TextDirection;
  availability: LanguageAvailability;
  /** BCP-47 tag for Intl formatting. */
  intlTag: string;
  /**
   * Dictionary resource version. Bump when that language's strings change in a
   * way that should invalidate any client-side dictionary cache keyed by id.
   * Hashed Vite chunks already bust HTTP cache; this covers in-memory/session.
   */
  version: string;
};

/**
 * All known product locales. New languages are added here first; a dictionary
 * file and an importer land only when availability becomes `available`.
 */
export const LANGUAGE_REGISTRY: readonly LanguageRegistryEntry[] = [
  // ── Available (human dictionaries in src/lib/i18n/locales) ───────────────
  { id: 'en', nativeName: 'English', englishName: 'English', direction: 'ltr', availability: 'available', intlTag: 'en-GB', version: '2' },
  { id: 'pt', nativeName: 'Português', englishName: 'Portuguese', direction: 'ltr', availability: 'available', intlTag: 'pt-PT', version: '2' },
  { id: 'fr', nativeName: 'Français', englishName: 'French', direction: 'ltr', availability: 'available', intlTag: 'fr-FR', version: '2' },
  { id: 'es', nativeName: 'Español', englishName: 'Spanish', direction: 'ltr', availability: 'available', intlTag: 'es-ES', version: '2' },
  { id: 'sw', nativeName: 'Kiswahili', englishName: 'Swahili', direction: 'ltr', availability: 'available', intlTag: 'sw', version: '2' },

  // ── Angola / Central Africa ──────────────────────────────────────────────
  { id: 'umb', nativeName: 'Úmbúndú', englishName: 'Umbundu', direction: 'ltr', availability: 'available', intlTag: 'umb', version: '1' },
  { id: 'kg', nativeName: 'Kikongo', englishName: 'Kikongo', direction: 'ltr', availability: 'available', intlTag: 'kg', version: '1' },
  { id: 'ln', nativeName: 'Lingála', englishName: 'Lingala', direction: 'ltr', availability: 'available', intlTag: 'ln', version: '1' },
  /** Project-specific id until Ibinda / Fiote is officially validated. */
  { id: 'ibinda', nativeName: 'Ibinda', englishName: 'Ibinda (Fiote)', direction: 'ltr', availability: 'available', intlTag: 'ibinda', version: '1' },

  // ── Other African + Arabic ───────────────────────────────────────────────
  { id: 'ha', nativeName: 'Hausa', englishName: 'Hausa', direction: 'ltr', availability: 'available', intlTag: 'ha', version: '1' },
  { id: 'fon', nativeName: 'Fon', englishName: 'Fon', direction: 'ltr', availability: 'available', intlTag: 'fon', version: '1' },
  { id: 'om', nativeName: 'Afaan Oromoo', englishName: 'Oromo', direction: 'ltr', availability: 'available', intlTag: 'om', version: '1' },
  { id: 'am', nativeName: 'አማርኛ', englishName: 'Amharic', direction: 'ltr', availability: 'available', intlTag: 'am', version: '1' },
  { id: 'ti', nativeName: 'ትግርኛ', englishName: 'Tigrinya', direction: 'ltr', availability: 'available', intlTag: 'ti', version: '1' },
  { id: 'so', nativeName: 'Soomaali', englishName: 'Somali', direction: 'ltr', availability: 'available', intlTag: 'so', version: '1' },
  { id: 'zu', nativeName: 'isiZulu', englishName: 'Zulu', direction: 'ltr', availability: 'available', intlTag: 'zu', version: '1' },
  { id: 'wo', nativeName: 'Wolof', englishName: 'Wolof', direction: 'ltr', availability: 'available', intlTag: 'wo', version: '1' },
  { id: 'ff', nativeName: 'Fulfulde', englishName: 'Fulfulde', direction: 'ltr', availability: 'available', intlTag: 'ff', version: '1' },
  { id: 'zgh', nativeName: 'ⵜⴰⵎⴰⵣⵉⵖⵜ', englishName: 'Tamazight', direction: 'ltr', availability: 'available', intlTag: 'zgh', version: '1' },
  { id: 'ar', nativeName: 'العربية', englishName: 'Arabic', direction: 'rtl', availability: 'available', intlTag: 'ar', version: '1' },
] as const;

const byId = new Map(LANGUAGE_REGISTRY.map((entry) => [entry.id, entry]));

export function getLanguageEntry(id: string): LanguageRegistryEntry | undefined {
  return byId.get(id);
}

/** Selectable product languages (availability === available). */
export function availableLanguageIds(): string[] {
  return LANGUAGE_REGISTRY.filter((e) => e.availability === 'available').map((e) => e.id);
}

export function isAvailableLanguage(id: unknown): id is string {
  return typeof id === 'string' && byId.get(id)?.availability === 'available';
}

export function languageDirection(id: string): TextDirection {
  return byId.get(id)?.direction ?? 'ltr';
}

export function languageVersion(id: string): string {
  return byId.get(id)?.version ?? '0';
}

/** Apply lang + dir on <html> for a11y and CSS logical properties. */
export function applyDocumentLanguage(id: string): void {
  if (typeof document === 'undefined') return;
  const entry = byId.get(id);
  document.documentElement.lang = entry?.intlTag ?? id;
  document.documentElement.dir = entry?.direction ?? 'ltr';
}
