/**
 * Golden identity: with PANFILO_SPECIALISTS disabled, prompts and tool lists
 * must match the pre-specialist tip (byte-identical system string; full tool catalogue).
 */
import { describe, expect, it } from 'vitest';
import {
  PANFILO_SPECIALISTS,
  filterToolsForSpecialist,
  parseSpecialistFlags,
  resolvePanfiloSpecialist,
  withSpecialistFocusPrompt,
} from './panfiloSpecialists';

/** Frozen sample of a panel-like system prompt (not the live builder — identity of the focus helper). */
const GOLDEN_SYSTEM = [
  'You are Panfilo.ai on HIMMIH TRIP (immitrip.com).',
  'Answer in the member\'s language.',
  'Data changes need a confirmation card.',
  'PANEL_PROMPT_VERSION=golden-r0',
].join('\n');

const CATALOGUE = [
  { name: 'search_jobs' },
  { name: 'get_talent_profile' },
  { name: 'save_talent_profile' },
  { name: 'get_user_profile' },
  { name: 'search_accommodation' },
  { name: 'book_service' },
  { name: 'search_regulations' },
  { name: 'validate_document' },
] as const;

describe('golden identity — specialists off', () => {
  const enabled = parseSpecialistFlags('off');

  it('flag off keeps system prompt byte-identical for every specialist keyword message', () => {
    const messages = [
      'Quero um CV para a vaga',
      'visto AIMA Portugal',
      'hotel em Lisboa',
      'viajo sozinho',
      'com a família',
      'risco de fraude',
      'checklist do passaporte',
      'integrar stripe',
      'olá',
      '',
    ];
    for (const message of messages) {
      const r = resolvePanfiloSpecialist({ message, enabled });
      expect(r.specialist).toBeNull();
      expect(withSpecialistFocusPrompt(GOLDEN_SYSTEM, r)).toBe(GOLDEN_SYSTEM);
      expect(filterToolsForSpecialist(CATALOGUE, r.specialist)).toEqual(CATALOGUE);
    }
  });

  it('every pack can activate only when its flag is on — and then is additive', () => {
    for (const id of PANFILO_SPECIALISTS) {
      const r = resolvePanfiloSpecialist({
        message: 'x',
        enabled: parseSpecialistFlags(id),
        forced: id,
      });
      expect(r.specialist).toBe(id);
      const next = withSpecialistFocusPrompt(GOLDEN_SYSTEM, r);
      expect(next.startsWith(GOLDEN_SYSTEM)).toBe(true);
      expect(next.length).toBeGreaterThan(GOLDEN_SYSTEM.length);
      expect(next).toContain('SPECIALIST_FOCUS');
      expect(next).toContain(`Product agent remains ${r.productAgent}`);
    }
  });
});
