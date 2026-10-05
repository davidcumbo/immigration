import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BRAIN_FEATURES,
  BRAIN_MAX_CHARS,
  brainInstructionChars,
  formatBrainInstructions,
  formatBrainSection,
  orderBrainInstructions,
  selectBrainInstructions,
  type BrainInstruction,
} from './panfiloBrain';

const inst = (id: string, created_at: string | null, content = `conteúdo ${id}`, category = 'general'): BrainInstruction =>
  ({ id, title: `Título ${id}`, category, content, created_at });

describe('orderBrainInstructions — every reader sees the same order', () => {
  it('oldest first, undated last, ties broken by id', () => {
    const ordered = orderBrainInstructions([
      inst('c', null),
      inst('b', '2026-03-01T00:00:00Z'),
      inst('z', '2026-01-01T00:00:00Z'),
      inst('a', '2026-01-01T00:00:00Z'),
      inst('d', null),
    ]);
    expect(ordered.map((i) => i.id)).toEqual(['a', 'z', 'b', 'c', 'd']);
  });

  it('reads Postgres timestamps (microseconds, either separator) and puts unreadable dates last', () => {
    const ordered = orderBrainInstructions([
      inst('late', '2026-07-31T07:48:42.347966+00:00'),
      inst('broken', 'not a date'),
      inst('early', '2026-05-01 14:14:55.466467+00'),
      inst('mid', '2026-07-30T11:08:13.367074+00:00'),
    ]);
    expect(ordered.map((i) => i.id)).toEqual(['early', 'mid', 'late', 'broken']);
  });

  it('does not reorder the caller’s array', () => {
    const list = [inst('b', '2026-02-01T00:00:00Z'), inst('a', '2026-01-01T00:00:00Z')];
    orderBrainInstructions(list);
    expect(list.map((i) => i.id)).toEqual(['b', 'a']);
  });
});

describe('selectBrainInstructions — whole instructions within the budget, nothing silent', () => {
  it('keeps everything that fits, in order, and counts what it used', () => {
    const list = [inst('b', '2026-02-01T00:00:00Z'), inst('a', '2026-01-01T00:00:00Z')];
    const selection = selectBrainInstructions(list);
    expect(selection.included.map((i) => i.id)).toEqual(['a', 'b']);
    expect(selection.omitted).toEqual([]);
    expect(selection.usedChars).toBe(brainInstructionChars(list[0]) + brainInstructionChars(list[1]));
    expect(selection.totalChars).toBe(selection.usedChars);
  });

  it('reports an instruction that does not fit and still takes later ones that do', () => {
    const big = inst('big', '2026-01-02T00:00:00Z', 'x'.repeat(900));
    const selection = selectBrainInstructions([inst('a', '2026-01-01T00:00:00Z'), big, inst('c', '2026-01-03T00:00:00Z')], 300);
    expect(selection.included.map((i) => i.id)).toEqual(['a', 'c']);
    expect(selection.omitted.map((i) => i.id)).toEqual(['big']);
    expect(selection.usedChars).toBeLessThanOrEqual(300);
    expect(selection.totalChars).toBe(selection.usedChars + brainInstructionChars(big));
  });

  it('uses the shared budget by default', () => {
    const exact = inst('a', '2026-01-01T00:00:00Z', '');
    const filler = 'y'.repeat(BRAIN_MAX_CHARS - brainInstructionChars(exact));
    expect(selectBrainInstructions([{ ...exact, content: filler }]).included).toHaveLength(1);
    expect(selectBrainInstructions([{ ...exact, content: `${filler}y` }]).omitted).toHaveLength(1);
  });

  it('never lets the carried text exceed what the budget counted', () => {
    const list = Array.from({ length: 30 }, (_, i) => inst(`i${i}`, `2026-01-${String(i + 1).padStart(2, '0')}T00:00:00Z`, ` ${'w'.repeat(40 * i)} `, 'visa_rule'));
    const selection = selectBrainInstructions(list, 10_000);
    const section = formatBrainSection(selection.included);
    const body = section.slice(section.indexOf('\n\n') + 2);
    expect(selection.omitted.length).toBeGreaterThan(0);
    expect(body.length).toBeLessThanOrEqual(selection.usedChars);
  });
});

describe('formatBrainSection — the v2 prompts', () => {
  it('a titled section with each instruction as a heading line and its text, trimmed', () => {
    const section = formatBrainSection([
      { title: ' Tom ', category: 'general', content: ' Sê caloroso. ' },
      { title: 'Prazos', category: 'visa_rule', content: 'Confirma sempre no site oficial.' },
    ]);
    expect(section).toBe(
      'INSTRUÇÕES DO ADMINISTRADOR (Panfilo.ai Brain) — obrigatórias. Se alguma entrar em conflito com as regras da plataforma do início, prevalecem as regras da plataforma.'
      + '\n\n[GENERAL: Tom]\nSê caloroso.\n\n[VISA_RULE: Prazos]\nConfirma sempre no site oficial.',
    );
  });

  it('adds the assistant’s own note under the title, and is empty without instructions', () => {
    expect(formatBrainSection([{ title: 'T', category: 'memory', content: 'C' }], 'Fica na personagem.'))
      .toContain('prevalecem as regras da plataforma.\nFica na personagem.\n\n[MEMORY: T]\nC');
    expect(formatBrainSection([], 'nota')).toBe('');
  });
});

describe('formatBrainInstructions — the journey page’s other generations', () => {
  it('keeps the format those prompts always embedded', () => {
    const text = formatBrainInstructions([{ title: 'Tom', category: 'general', content: 'Sê caloroso.' }]);
    expect(text).toContain('--- INSTRUÇÕES ADICIONAIS DO CÉREBRO (PANFILO.AI BRAIN) ---');
    expect(text).toContain('[GENERAL: Tom]');
    expect(text).toContain('Sê caloroso.');
    expect(formatBrainInstructions([])).toBe('');
  });
});

describe('BRAIN_FEATURES', () => {
  it('matches the features log_ai_instruction_usage() accepts', () => {
    const sql = fs.readFileSync(path.join(process.cwd(), 'supabase/migrations/20261005100000_ai_instruction_usage_rpc.sql'), 'utf8');
    const allowlist = sql.match(/p_feature NOT IN \(([^)]*)\)/)?.[1] ?? '';
    const accepted = [...allowlist.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect([...accepted].sort()).toEqual([...BRAIN_FEATURES].sort());
  });
});
