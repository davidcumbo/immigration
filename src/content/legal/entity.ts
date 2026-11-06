/**
 * Who the legal pages speak for, and where people can reach them — the one place to change it.
 *
 * The addresses are the ones the pages already published; they are on the immigration7.com
 * domain, not immitrip.com, so confirm each mailbox exists and is read before relying on it.
 * Everything optional below is shown only when it is filled in: the pages never print a blank,
 * a placeholder or an invented company detail.
 */

import type { ContactTopic } from './types';

export const SITE_ORIGIN = 'https://immitrip.com';

export const CONTACT_ADDRESSES: Readonly<Record<ContactTopic, string>> = Object.freeze({
  legal: 'legal@immigration7.com',
  privacy: 'privacy@immigration7.com',
  accessibility: 'accessibility@immigration7.com',
  support: 'support@immigration7.com',
});

export const CONTACT_ADDRESS_LIST: readonly string[] = Object.freeze(Object.values(CONTACT_ADDRESSES));

export const BRAND = Object.freeze({
  /** The platform's name, everywhere it is shown (the owner, 2026-11-06). */
  name: 'HIMMIH TRIP',
  /** Other names people search for: the short "HIMMIH", and the domain, immitrip.com. */
  alternateNames: ['HIMMIH', 'Immitrip'],
  founder: 'David Cumbo',
  founderAlias: 'D.C',
  /** The year the owner's About page gives for the foundation. */
  foundingYear: '2024',
  /** The mark used as the organization's logo in structured data (512 × 512). */
  logoPath: '/icons/icon-512.png',
});

/**
 * Registered details of the company that operates the service. Leave `null` until they are
 * known: a Terms page that names an entity, an address or a governing law must name the real one.
 */
export const LEGAL_ENTITY: {
  companyName: string | null;
  registeredOffice: string | null;
  registrationNumber: string | null;
  governingLaw: string | null;
} = {
  companyName: null,
  registeredOffice: null,
  registrationNumber: null,
  governingLaw: null,
};
