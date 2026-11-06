/** What countryFacts.generated.ts holds for each ISO country (see scripts/generate-country-facts.mjs). */
export interface CountryFacts {
  /** In English; capitalNames carries the pt/es/fr/sw names that differ. Null where there is none (Macau). */
  capital: string | null;
  capitalNames?: Partial<Record<'pt' | 'es' | 'fr' | 'sw', string>>;
  /** Official languages: [ISO 639-3 code, English name]. */
  languages: Array<[string, string]>;
  /** Currencies: [ISO 4217 code, symbol]. */
  currencies: Array<[string, string]>;
  callingCode: string | null;
  tld: string | null;
  /** The UN geoscheme subregion, in English ("Southern Europe"). */
  subregion: string | null;
  /** Land neighbours, as ISO codes of the platform's list. */
  borders: string[];
  /** km². */
  area: number | null;
  landlocked: boolean;
  unMember: boolean;
  independent: boolean;
}
