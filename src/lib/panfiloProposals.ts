/**
 * How a change Panfilo proposes relates to a card already proposed for the same target (one task, the
 * plan, one service's booking) — one rule for the server, within an answer (worker/ai/toolTurn.ts), and
 * for the page, across answers (src/components/ai/AssistantProposals.tsx):
 *   - "covered": the card already makes every change the new proposal asks for (an exact repeat, or
 *     part of it): the card stays and the proposal adds nothing — three identical cards (2026-10-25);
 *   - "replace": the new proposal says at least everything the card said (a correction, a refinement):
 *     it takes the card's place, so one card stays and nothing it asked for is lost;
 *   - "separate": each asks for something the other does not: both stay, or a change would be lost.
 * A booking is one time of one service: the same time (and mode) is covered, any other replaces it.
 */
export type ProposalRelation = 'covered' | 'replace' | 'separate';

/** One argument as compared: an id in lower case (a model writes them either way). */
function comparable(key: string, value: unknown): string {
  return JSON.stringify(typeof value === 'string' && (key === 'id' || key.endsWith('_id')) ? value.toLowerCase() : value);
}

export function proposalRelation(tool: string, card: Readonly<Record<string, unknown>>, proposal: Readonly<Record<string, unknown>>): ProposalRelation {
  const equal = (key: string) => comparable(key, card[key]) === comparable(key, proposal[key]);
  const same = (key: string) => key in card && key in proposal && equal(key);
  if (tool === 'book_service') return equal('starts_at') && (!('mode' in proposal) || equal('mode')) ? 'covered' : 'replace';
  // The target already matched on the id.
  const keysOf = (args: Readonly<Record<string, unknown>>) => Object.keys(args).filter((key) => key !== 'id');
  if (keysOf(proposal).every(same)) return 'covered';
  if (keysOf(card).every((key) => key in proposal)) return 'replace';
  return 'separate';
}
