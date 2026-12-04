/**
 * The public seller record (Admin → Geral → Vendedor). The browser talks only to the Worker.
 * An empty field is an empty string: the legal pages then keep the generic wording.
 */

import { isPublicSeller, type PublicSeller } from '../content/legal/sellerCopy';
import { platformUrl } from './platform';

export const LEGAL_SELLER_PATH = '/api/legal-seller';

export const EMPTY_SELLER: PublicSeller = {
  companyName: '',
  registeredOffice: '',
  registrationNumber: '',
  governingLaw: '',
};

export async function readLegalSeller(): Promise<PublicSeller | null> {
  const response = await fetch(platformUrl(LEGAL_SELLER_PATH), { headers: { Accept: 'application/json' } });
  if (!response.ok) return null;
  const data: unknown = await response.json().catch(() => null);
  return isPublicSeller(data) ? data : null;
}

export async function saveLegalSeller(token: string, seller: PublicSeller): Promise<void> {
  const response = await fetch(platformUrl(LEGAL_SELLER_PATH), {
    method: 'PUT',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(seller),
  });
  if (!response.ok) {
    throw new Error(response.status === 403 ? 'forbidden' : 'save_failed');
  }
}
