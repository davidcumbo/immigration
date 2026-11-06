/**
 * The company details and the governing law, in the legal texts — only the parts the owner has
 * filled in (src/content/legal/entity.ts). With nothing filled in, the Terms say nothing about an
 * entity they cannot name and use a governing-law clause that does not pretend to a country.
 */

import { LEGAL_ENTITY } from './entity';
import type { Block, Lang } from './types';

export function operatorBlocks(lang: Lang): Block[] {
  const { companyName, registeredOffice, registrationNumber } = LEGAL_ENTITY;
  if (!companyName) return [];
  const text: Record<Lang, string> = {
    pt: `O serviço é operado por **${companyName}**${registeredOffice ? `, com sede em ${registeredOffice}` : ''}${registrationNumber ? ` (registo n.º ${registrationNumber})` : ''}.`,
    en: `The service is operated by **${companyName}**${registeredOffice ? `, with its registered office at ${registeredOffice}` : ''}${registrationNumber ? ` (registration no. ${registrationNumber})` : ''}.`,
    fr: `Le service est exploité par **${companyName}**${registeredOffice ? `, dont le siège est situé à ${registeredOffice}` : ''}${registrationNumber ? ` (immatriculation n° ${registrationNumber})` : ''}.`,
    es: `El servicio lo opera **${companyName}**${registeredOffice ? `, con domicilio social en ${registeredOffice}` : ''}${registrationNumber ? ` (registro n.º ${registrationNumber})` : ''}.`,
    sw: `Huduma inaendeshwa na **${companyName}**${registeredOffice ? `, yenye ofisi iliyosajiliwa ${registeredOffice}` : ''}${registrationNumber ? ` (namba ya usajili ${registrationNumber})` : ''}.`,
  };
  return [{ type: 'p', text: text[lang] }];
}

/** The governing-law paragraph: the named law when there is one, else the clause that names none. */
export function governingLawText(lang: Lang): string {
  const law = LEGAL_ENTITY.governingLaw;
  const named: Record<Lang, string> = {
    pt: `Estes Termos regem-se pela lei de ${law}, sem prejuízo das normas imperativas de proteção do consumidor do país onde reside.`,
    en: `These Terms are governed by the law of ${law}, without prejudice to the mandatory consumer-protection rules of the country where you live.`,
    fr: `Les présentes Conditions sont régies par le droit de ${law}, sans préjudice des règles impératives de protection des consommateurs du pays où vous résidez.`,
    es: `Estos Términos se rigen por la ley de ${law}, sin perjuicio de las normas imperativas de protección del consumidor del país en el que resida.`,
    sw: `Masharti haya yanaongozwa na sheria ya ${law}, bila kuathiri kanuni za lazima za ulinzi wa mlaji za nchi unayoishi.`,
  };
  const generic: Record<Lang, string> = {
    pt: 'Estes Termos regem-se pela lei aplicável ao contrato entre si e a HIMMIH TRIP, sem prejuízo das normas imperativas de proteção do consumidor do país onde reside.',
    en: 'These Terms are governed by the law that applies to the contract between you and HIMMIH TRIP, without prejudice to the mandatory consumer-protection rules of the country where you live.',
    fr: "Les présentes Conditions sont régies par le droit applicable au contrat entre vous et HIMMIH TRIP, sans préjudice des règles impératives de protection des consommateurs du pays où vous résidez.",
    es: 'Estos Términos se rigen por la ley aplicable al contrato entre usted y HIMMIH TRIP, sin perjuicio de las normas imperativas de protección del consumidor del país en el que resida.',
    sw: 'Masharti haya yanaongozwa na sheria inayotumika kwa mkataba kati yako na HIMMIH TRIP, bila kuathiri kanuni za lazima za ulinzi wa mlaji za nchi unayoishi.',
  };
  return law ? named[lang] : generic[lang];
}
