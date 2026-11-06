/**
 * How a change Panfilo proposes relates to a card already proposed for the same target (one task, the
 * plan, one service's booking) — the server applies it within an answer (worker/ai/toolTurn.ts) and
 * the page across answers (src/components/ai/AssistantProposals.tsx):
 *   - "covered": the card already makes every change the proposal asks for, with the same values (an
 *     exact repeat, or part of it) — three identical cards (2026-10-25);
 *   - "replace": the proposal corrects the card (a field both set, to another value), says at least
 *     everything it said, or creates the same new row (two cards would insert it twice);
 *   - "separate": two different changes to one existing row: both cards stay, or one would be lost.
 * A booking is one time of one service: the same time, mode and note (no new note) is covered; any
 * other replaces it. A request for quotes is one text to one set of specialists on stated terms: the
 * same text to the same specialists, with every term the proposal states the same, is covered; anything
 * else replaces it (one open card per chat). Accepting a quote is one quote at one time: the same pair
 * is covered, another time or another quote replaces it.
 */
export type ProposalRelation = 'covered' | 'replace' | 'separate';

/**
 * What a request card states besides its text and specialists — the terms sent, and the need and city
 * its ranking reads: one that differs is a correction, never a repeat.
 */
const REQUEST_TERMS = ['case_type', 'kind', 'country', 'mode_wanted', 'window', 'sensitive', 'need', 'city'] as const;

/** The tools that create a new row when they carry no id (journey_*_upsert inserts whenever there is none). */
const ROW_TOOLS: ReadonlySet<string> = new Set(['create_or_update_task', 'create_or_update_milestone', 'create_or_update_budget_item']);

/** The tools that make something new on every confirmation: a booking, a request for quotes, an accepted quote (the booking it creates). */
const NEW_EACH_TIME: ReadonlySet<string> = new Set(['book_service', 'request_specialist_quotes', 'accept_specialist_quote']);

/** A change that makes something new each time it is confirmed: a booking, a request, or a row with no id (journey_*_upsert inserts it again). */
export function makesNew(tool: string, args: Readonly<Record<string, unknown>>): boolean {
  return NEW_EACH_TIME.has(tool) || (ROW_TOOLS.has(tool) && typeof args.id !== 'string');
}

/** One argument as compared: an id in lower case (a model writes them either way), a list of ids as a sorted set. */
function comparable(key: string, value: unknown): string {
  if (key === 'specialist_ids' && Array.isArray(value)) {
    return JSON.stringify(value.map((id) => (typeof id === 'string' ? id.toLowerCase() : id)).sort());
  }
  return JSON.stringify(typeof value === 'string' && (key === 'id' || key.endsWith('_id')) ? value.toLowerCase() : value);
}

export function proposalRelation(tool: string, card: Readonly<Record<string, unknown>>, proposal: Readonly<Record<string, unknown>>): ProposalRelation {
  const equal = (key: string) => comparable(key, card[key]) === comparable(key, proposal[key]);
  const same = (key: string) => key in card && key in proposal && equal(key);
  if (tool === 'book_service') {
    return equal('starts_at') && (!('mode' in proposal) || equal('mode')) && (!('note' in proposal) || equal('note')) ? 'covered' : 'replace';
  }
  if (tool === 'request_specialist_quotes') {
    // A term the proposal leaves out is narrower, not another value.
    const sameTerms = REQUEST_TERMS.every((key) => !(key in proposal) || equal(key));
    return equal('specialist_ids') && equal('title') && equal('brief') && sameTerms ? 'covered' : 'replace';
  }
  if (tool === 'accept_specialist_quote') {
    return equal('quote_id') && equal('starts_at') ? 'covered' : 'replace';
  }
  // The target already matched on the id.
  const keysOf = (args: Readonly<Record<string, unknown>>) => Object.keys(args).filter((key) => key !== 'id');
  if (keysOf(proposal).every(same)) return 'covered';
  if (ROW_TOOLS.has(tool) && typeof card.id !== 'string') return 'replace';
  if (keysOf(proposal).some((key) => key in card && !equal(key))) return 'replace';
  if (keysOf(card).every((key) => key in proposal)) return 'replace';
  return 'separate';
}

/** Every argument the same (ids in any case): the very same change, proposed again. */
export function sameProposal(card: Readonly<Record<string, unknown>>, proposal: Readonly<Record<string, unknown>>): boolean {
  const keys = new Set([...Object.keys(card), ...Object.keys(proposal)]);
  return [...keys].every((key) => key in card && key in proposal && comparable(key, card[key]) === comparable(key, proposal[key]));
}
