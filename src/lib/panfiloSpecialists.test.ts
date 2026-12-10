import { describe, expect, it } from 'vitest';
import {
  PANFILO_SPECIALISTS,
  SPECIALIST_LABEL,
  SPECIALIST_PROMPT_PACK,
  filterToolsForSpecialist,
  parseSpecialistFlags,
  resolvePanfiloSpecialist,
  specialistToolFocus,
  withSpecialistFocusPrompt,
} from './panfiloSpecialists';
import { readSource } from '../test/readSource';

describe('panfilo specialist flags (R0 — default off)', () => {
  it('treats missing/off as no specialists enabled', () => {
    for (const raw of [undefined, null, '', 'off', '0', 'false', '  OFF  ']) {
      expect(parseSpecialistFlags(raw).size).toBe(0);
    }
  });

  it('enables all on on/all/* and subsets from CSV', () => {
    expect([...parseSpecialistFlags('on')].sort()).toEqual([...PANFILO_SPECIALISTS].sort());
    expect([...parseSpecialistFlags('job,document')].sort()).toEqual(['document', 'job']);
    expect(parseSpecialistFlags('job,nope,migration').has('migration')).toBe(true);
    expect(parseSpecialistFlags('job,nope,migration').has('nope' as 'job')).toBe(false);
  });
});

describe('resolvePanfiloSpecialist', () => {
  it('never picks a specialist when flags are off — product agent unchanged', () => {
    const r = resolvePanfiloSpecialist({
      message: 'Quero um CV para a vaga e um visto',
      enabled: new Set(),
      forced: 'job',
    });
    expect(r).toEqual({ specialist: null, productAgent: 'trip_agent', reason: 'disabled' });
  });

  it('keyword-routes only among enabled specialists', () => {
    const enabled = parseSpecialistFlags('job,migration');
    expect(resolvePanfiloSpecialist({
      message: 'Je veux un CV pour le poste Infirmière',
      enabled,
    }).specialist).toBe('job');
    expect(resolvePanfiloSpecialist({
      message: 'Quero saber o visto AIMA para Portugal',
      enabled,
    }).specialist).toBe('migration');
    expect(resolvePanfiloSpecialist({
      message: 'Quero um hotel em Lisboa',
      enabled,
    }).specialist).toBeNull();
  });

  it('honours forced only when that specialist is enabled', () => {
    expect(resolvePanfiloSpecialist({
      message: 'olá',
      enabled: parseSpecialistFlags('safety'),
      forced: 'safety',
    }).reason).toBe('forced');
    expect(resolvePanfiloSpecialist({
      message: 'olá',
      enabled: parseSpecialistFlags('job'),
      forced: 'safety',
    }).specialist).toBeNull();
  });
});

describe('withSpecialistFocusPrompt — identity when no specialist', () => {
  const base = 'SYSTEM RULES v1\nBe helpful.';

  it('returns the exact same system string when specialists are disabled', () => {
    const r = resolvePanfiloSpecialist({ message: 'CV e visto', enabled: new Set() });
    expect(withSpecialistFocusPrompt(base, r)).toBe(base);
  });

  it('appends every specialist pack when that pack is forced on', () => {
    for (const id of PANFILO_SPECIALISTS) {
      const r = resolvePanfiloSpecialist({
        message: 'olá',
        enabled: parseSpecialistFlags(id),
        forced: id,
      });
      const next = withSpecialistFocusPrompt(base, r);
      expect(next.startsWith(base)).toBe(true);
      expect(next).toContain(SPECIALIST_LABEL[id]);
      expect(next).toContain(SPECIALIST_PROMPT_PACK[id].slice(0, 40));
      expect(specialistToolFocus(id)?.length).toBeGreaterThan(0);
    }
  });

  it('filterToolsForSpecialist is identity when specialist is null', () => {
    const tools = [{ name: 'search_jobs' }, { name: 'get_user_profile' }, { name: 'book_service' }];
    expect(filterToolsForSpecialist(tools, null)).toEqual(tools);
    const jobOnly = filterToolsForSpecialist(tools, 'job');
    expect(jobOnly.map((t) => t.name)).toEqual(['search_jobs']);
  });
});

describe('R0 wiring stays additive', () => {
  it('Worker turn path reads PANFILO_SPECIALISTS without replacing trip/business agents', () => {
    const index = readSource('worker/index.ts');
    expect(index).toContain('parseSpecialistFlags');
    expect(index).toContain('resolvePanfiloSpecialist');
    expect(index).toContain('PANFILO_SPECIALISTS');
    const panel = readSource('worker/ai/panelTurn.ts');
    expect(panel).toContain('withSpecialistFocusPrompt');
    expect(panel).toContain('filterToolsForSpecialist');
    expect(readSource('wrangler.worker.jsonc')).toContain('"PANFILO_SPECIALISTS": "all"');
    // Kill-switch still documented: parseSpecialistFlags('off') remains the identity path.
    expect(parseSpecialistFlags('off').size).toBe(0);
    // Product agents remain the only case-runtime names.
    expect(readSource('worker/panfilo/types.ts')).toContain('"trip_agent" | "business_agent"');
  });

  it('apps/ai assistant_model wires specialist focus without replacing façades', () => {
    const model = readSource('apps/ai/app/core/assistant_model.py');
    expect(model).toContain('with_specialist_focus_prompt');
    expect(model).toContain('trip_agent');
    expect(model).toContain('business_agent');
    const py = readSource('apps/ai/app/core/specialists.py');
    for (const id of PANFILO_SPECIALISTS) {
      expect(py).toContain(`"${id}"`);
      expect(py).toContain(SPECIALIST_LABEL[id]);
    }
  });
});
