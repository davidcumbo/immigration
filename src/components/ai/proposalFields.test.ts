import { describe, expect, it } from 'vitest';
import pt from '../../lib/i18n/locales/pt';
import { proposalFields } from './proposalFields';

const t = (key: string) => (pt as Record<string, string>)[key] ?? key;
const fields = (tool: string, args: Record<string, unknown>) => proposalFields(tool, args, t, 'pt');

describe('what a card writes, line by line (src/components/ai/AssistantProposals.tsx)', () => {
  it('says every field a task change writes, in the member\'s words — the name is the headline\'s', () => {
    expect(fields('create_or_update_task', {
      id: '00000000-0000-4000-8000-000000000001', title: 'Traduzir o diploma', status: 'in_progress', priority: 'high',
      category: 'documents', stage: 'gather_documents', due_date: '2026-11-03', description: 'Tradução certificada',
    })).toEqual([
      ['Estado', pt.relocStatusInProgress],
      ['Prioridade', pt.relocPriorityHigh],
      ['Categoria', pt.relocCategory_documents],
      ['Etapa', 'Reunir Documentos'],
      ['Data limite', expect.stringContaining('2026')],
      ['Descrição', 'Tradução certificada'],
    ]);
  });

  it('reads a due day as the day it names, wherever the member is', () => {
    const [[, due]] = fields('create_or_update_task', { due_date: '2026-11-03' });
    expect(due).toMatch(/\b3\b/);
    expect(due).not.toMatch(/\b2\b/);
  });

  it('shows an amount with its currency and cents, a currency alone only when no amount goes with it', () => {
    const plain = (rows: Array<[string, string]>) => rows.map(([label, value]) => [label, value.replace(/\s/g, ' ')]);
    expect(plain(fields('create_or_update_budget_item', { label: 'Renda', planned_amount: 650, currency: 'EUR', category: 'housing' })))
      .toEqual([['Montante', expect.stringMatching(/^€ ?650$|^650 €$/)], ['Categoria', pt.relocBudgetCat_housing]]);
    expect(plain(fields('create_or_update_budget_item', { planned_amount: 49.9, currency: 'eur' }))[0][1]).toMatch(/49,90/);
    expect(fields('create_or_update_budget_item', { id: '00000000-0000-4000-8000-000000000002', currency: 'brl' })).toEqual([['Moeda', 'BRL']]);
  });

  it('says what a plan change writes, and whether a milestone is reached', () => {
    expect(fields('create_relocation_plan', { destination_country: 'Canadá', goal_type: 'Estudo', purpose: 'Mestrado', visa_type: 'Study permit', current_stage: 'apply_visa' })).toEqual([
      ['Destino', 'Canadá'], ['Objetivo', 'Estudo'], ['Motivo', 'Mestrado'], ['Visto', 'Study permit'], ['Etapa atual', 'Solicitar Visto'],
    ]);
    expect(fields('create_or_update_milestone', { id: '00000000-0000-4000-8000-000000000003', reached: true })).toEqual([['Atingido', 'Sim']]);
  });

  it('says when a change leaves a description or notes blank: on a row that exists, Confirm erases what was there', () => {
    const ID = '00000000-0000-4000-8000-000000000001';
    expect(fields('create_or_update_task', { id: ID, status: 'done', description: '' })).toEqual([['Estado', pt.relocStatusDone], ['Descrição', 'Em branco']]);
    expect(fields('create_or_update_milestone', { id: ID, description: ' ' })).toEqual([['Descrição', 'Em branco']]);
    expect(fields('create_or_update_budget_item', { id: ID, notes: '' })).toEqual([['Notas', 'Em branco']]);
    // A new row with nothing in it writes nothing there: no line.
    expect(fields('create_or_update_task', { title: 'Traduzir o diploma', description: '' })).toEqual([]);
  });

  it('gives the name exactly as it is written when the headline\'s cleaned form shows it otherwise', () => {
    expect(fields('create_or_update_task', { title: 'Pagar a taxa #2' })).toEqual([['Título', 'Pagar a taxa #2']]);
    expect(fields('create_or_update_budget_item', { id: '00000000-0000-4000-8000-000000000002', label: '**Renda**' })).toEqual([['Descrição', '**Renda**']]);
  });

  it('adds nothing for a card whose headline says it all, or a tool it does not know', () => {
    expect(fields('validate_document', { document_id: '00000000-0000-4000-8000-0000000000d1' })).toEqual([]);
    expect(fields('create_or_update_task', { title: 'Traduzir o diploma' })).toEqual([]);
    expect(fields('drop_everything', { title: 'x' })).toEqual([]);
  });

  it('draws the Professional Profile save as a table of every change the member confirms', () => {
    expect(fields('save_talent_profile', {
      changes: [
        { section: 'Pessoal', field: 'Título', value: 'Enfermeira' },
        { section: 'Competências', field: 'Lista', value: 'Cuidados' },
      ],
      profile: { headline: 'Enfermeira' },
    })).toEqual([
      ['Pessoal · Título', 'Enfermeira'],
      ['Competências · Lista', 'Cuidados'],
    ]);
  });
});
