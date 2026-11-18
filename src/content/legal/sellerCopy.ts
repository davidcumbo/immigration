/**
 * The seller line and the named governing law, built only from what the admin saved.
 * Empty fields stay empty: the Terms keep the generic clause and name no company.
 * These strings are rendered as text, never through the inline-mark parser.
 */

import type { Lang } from './types';

export interface PublicSeller {
  companyName: string;
  registeredOffice: string;
  registrationNumber: string;
  governingLaw: string;
}

export function isPublicSeller(value: unknown): value is PublicSeller {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return ['companyName', 'registeredOffice', 'registrationNumber', 'governingLaw'].every((key) => typeof row[key] === 'string');
}

export function sellerOperatorLine(lang: Lang, seller: PublicSeller): string | null {
  const companyName = seller.companyName.trim();
  if (!companyName) return null;
  const registeredOffice = seller.registeredOffice.trim();
  const registrationNumber = seller.registrationNumber.trim();
  const text: Record<Lang, string> = {
    pt: `O serviço é operado por ${companyName}${registeredOffice ? `, com sede em ${registeredOffice}` : ''}${registrationNumber ? ` (registo n.º ${registrationNumber})` : ''}.`,
    en: `The service is operated by ${companyName}${registeredOffice ? `, with its registered office at ${registeredOffice}` : ''}${registrationNumber ? ` (registration no. ${registrationNumber})` : ''}.`,
    fr: `Le service est exploité par ${companyName}${registeredOffice ? `, dont le siège est situé à ${registeredOffice}` : ''}${registrationNumber ? ` (immatriculation n° ${registrationNumber})` : ''}.`,
    es: `El servicio lo opera ${companyName}${registeredOffice ? `, con domicilio social en ${registeredOffice}` : ''}${registrationNumber ? ` (registro n.º ${registrationNumber})` : ''}.`,
    sw: `Huduma inaendeshwa na ${companyName}${registeredOffice ? `, yenye ofisi iliyosajiliwa ${registeredOffice}` : ''}${registrationNumber ? ` (namba ya usajili ${registrationNumber})` : ''}.`,
  };
  return text[lang];
}

export function sellerLawLine(lang: Lang, seller: PublicSeller): string | null {
  const law = seller.governingLaw.trim();
  if (!law) return null;
  const named: Record<Lang, string> = {
    pt: `Estes Termos regem-se pela lei de ${law}, sem prejuízo das normas imperativas de proteção do consumidor do país onde reside.`,
    en: `These Terms are governed by the law of ${law}, without prejudice to the mandatory consumer-protection rules of the country where you live.`,
    fr: `Les présentes Conditions sont régies par le droit de ${law}, sans préjudice des règles impératives de protection des consommateurs du pays où vous résidez.`,
    es: `Estos Términos se rigen por la ley de ${law}, sin perjuicio de las normas imperativas de protección del consumidor del país en el que resida.`,
    sw: `Masharti haya yanaongozwa na sheria ya ${law}, bila kuathiri kanuni za lazima za ulinzi wa mlaji za nchi unayoishi.`,
  };
  return named[lang];
}
