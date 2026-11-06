import type { PanfiloAdjustmentAnswer, PanfiloRequest } from './panfiloQuotes';

/**
 * Modo PANFILO.ai, a specialist's answer in the panel chat: which answers Panfilo explains of its own
 * accord, and the id each explanation is stored under. The id is derived from the answer, so it is
 * said once — on any device, however often the page reads the requests again — because the
 * assistant's store answers a question it already stored with what it stored. Shared by the page,
 * which notices the answer, and the Worker, which reads it again and writes the event message itself.
 */

/** Starts the hidden question an explanation is stored under: the platform's word, never a member's bubble. */
export const PANFILO_UPDATE_MARKER = '[PANFILO_UPDATE]';

export type PanfiloUpdateStatus = 'quoted' | 'declined' | 'expired';

/** One answer of a specialist the chat explains. */
export interface PanfiloUpdateFact {
  requestId: string;
  recipientId: string;
  status: PanfiloUpdateStatus;
  /** The standing proposal's version when quoted (a revised proposal is news again); 0 otherwise. */
  version: number;
  /** How the specialist answered the member's adjustment, when it is news: kept, or left to lapse. */
  adjAnswer: Extract<PanfiloAdjustmentAnswer, 'kept' | 'expired'> | null;
}

const isAnswer = (status: string): status is PanfiloUpdateStatus => status === 'quoted' || status === 'declined' || status === 'expired';

/** The answers of the member's open requests that the chat explains, in the order the requests list them. */
export function panfiloUpdateFacts(requests: readonly PanfiloRequest[]): PanfiloUpdateFact[] {
  const facts: PanfiloUpdateFact[] = [];
  for (const request of requests) {
    if (request.status !== 'open') continue;
    for (const recipient of request.recipients) {
      const status = recipient.status;
      if (!isAnswer(status)) continue;
      const standing = recipient.quotes.find((quote) => quote.status === 'active');
      if (status === 'quoted' && !standing) continue;
      facts.push({
        requestId: request.id,
        recipientId: recipient.id,
        status,
        version: status === 'quoted' && standing ? standing.version : 0,
        adjAnswer: status === 'quoted' && (recipient.adjAnswer === 'kept' || recipient.adjAnswer === 'expired') ? recipient.adjAnswer : null,
      });
    }
  }
  return facts;
}

/** The question id an explanation is stored under: a uuid from SHA-256 of who, which answer and its state. */
export async function panfiloUpdateId(userId: string, fact: PanfiloUpdateFact): Promise<string> {
  const source = ['panfilo-update', userId.toLowerCase(), fact.recipientId.toLowerCase(), fact.status, String(fact.version), fact.adjAnswer ?? ''].join(':');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source)));
  const hex = Array.from(digest.slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Whether a stored question is an explanation's hidden one. */
export function isPanfiloUpdateMessage(content: string): boolean {
  return content.startsWith(PANFILO_UPDATE_MARKER);
}
