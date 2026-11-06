import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/supabase', () => ({ supabase: {} }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));

import { JourneyFinancialTab } from './JourneyFinancialTab';
import { JourneyLogisticsTab } from './JourneyLogisticsTab';
import { JourneyExtraTab } from './JourneyExtraTab';
import { DocumentDetail, DocumentListRow, type JourneyDocumentData } from './JourneyDocumentParts';
import { ChoiceRow, TopicRow } from './JourneyRows';

const t = (key: string) => key;
const noop = () => {};
const rows = (html: string) => html.match(/class="ui-list-row/g)?.length ?? 0;

const doc = (over: Partial<JourneyDocumentData> = {}): JourneyDocumentData => ({
  id: 'd1', title: 'Passaporte', description: 'Validade mínima', level: 1, image_url: 'https://files.example/p.png', status: 'pending',
  is_completed: false, is_pinned: false, ai_feedback: null, ai_suggestions: null, ...over,
});

describe('the financial tool, as Settings draws a list', () => {
  const props = {
    profile: { initial_budget: 15000, budget_currency: 'EUR' },
    expenses: [{ id: 'e1', description: 'Taxa de visto', category: 'visa', amount: 90, date: '2026-10-12' }],
    income: [{ id: 'i1', description: 'Poupança', category: 'income', amount: 6000, date: '2026-09-22' }],
    setIncome: noop, totalSpent: 90, currentBalance: 14910,
    handleAddIncome: noop, handleAddExpense: noop, handleDeleteExpense: noop, onOpenScreen: noop, t,
  };

  it('opens on its list: the three figures, then a row for each list that opens its own screen, with how many it holds', () => {
    const html = renderToStaticMarkup(<JourneyFinancialTab {...props} screen={null} />);
    expect(html).toContain('journeyFinancialSummary');
    expect(html).toContain('initialBudget');
    expect(html).toContain('currentBalance');
    expect(html).toContain('<nav class="ui-card" aria-label="financialTransactions">');
    expect(html).toContain('ui-list-chevron');
    // the lists themselves are not on the first screen
    expect(html).not.toContain('Taxa de visto');
    expect(html).not.toContain('addExpense');
  });

  it('draws the income on its own screen, with the way to add one more', () => {
    const html = renderToStaticMarkup(<JourneyFinancialTab {...props} screen="income" />);
    expect(html).toContain('Poupança');
    expect(html).toContain('addIncome');
    expect(html).not.toContain('Taxa de visto');
  });

  it('draws the expenses on their own screen, each with a labelled delete control', () => {
    const html = renderToStaticMarkup(<JourneyFinancialTab {...props} screen="expenses" />);
    expect(html).toContain('Taxa de visto');
    expect(html).toContain('visa');
    expect(html).toContain('12/10/2026');
    expect(html).toContain('aria-label="deleteTitle"');
    expect(html).toContain('addExpense');
  });

  it('says so in the list itself when it holds nothing', () => {
    const html = renderToStaticMarkup(<JourneyFinancialTab {...props} income={[]} screen="income" />);
    expect(html).toContain('noFinancialRecordFound');
    expect(html).toContain('addIncome');
  });
});

describe('the logistics tool', () => {
  const props = {
    packingList: [{ id: 'p1', item: 'Passaporte', category: 'Documentos', is_packed: true }, { id: 'p2', item: 'Adaptador', category: 'Eletrónica', is_packed: false }],
    arrivalChecklist: [{ id: 'a1', step: 'Abrir conta', is_completed: false }],
    emergencyContacts: [{ id: 'c1', name: 'Maria', phone: '+244 923 000 111', type: 'Família' }],
    handleAddPackingItem: noop, handleTogglePackingItem: async () => {}, handleAddArrivalStep: noop, handleToggleArrivalStep: async () => {},
    handleAddEmergencyContact: noop, onOpenScreen: noop, t,
  };

  it('lists its three lists with how far each is, and opens none of them on the first screen', () => {
    const html = renderToStaticMarkup(<JourneyLogisticsTab {...props} screen={null} />);
    expect(rows(html)).toBe(3);
    expect(html).toContain('1/2');
    expect(html).toContain('0/1');
    expect(html).not.toContain('Adaptador');
  });

  it('draws a checklist as pressable rows: a filled circle for what is done, a struck title', () => {
    const html = renderToStaticMarkup(<JourneyLogisticsTab {...props} screen="packing" />);
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('line-through');
    expect(html).toContain('Eletrónica');
  });

  it('keeps a long phone number out of the label\'s way: the value is its own element', () => {
    const html = renderToStaticMarkup(<JourneyLogisticsTab {...props} screen="contacts" />);
    expect(html).toContain('<span class="ui-list-value">+244 923 000 111</span>');
  });
});

describe('the "Mais" tool', () => {
  const props = { onOpenActionPlan: noop, courses: [{ id: 'k1', name: 'Português B1', institution: 'Universidade', status: 'Planeado' }], handleAddCourse: noop, notes: 'Ligar ao consulado', handleUpdateNotes: async () => {}, onOpenScreen: noop, t };

  it('points at the action plan instead of drawing a second list of tasks', () => {
    const html = renderToStaticMarkup(<JourneyExtraTab {...props} screen={null} />);
    expect(html).toContain('journeyTasksLiveInPlan');
    expect(html).not.toContain('Português B1');
  });

  it('keeps the notes on a screen of their own, with the auto-save line under them', () => {
    const html = renderToStaticMarkup(<JourneyExtraTab {...props} screen="notes" />);
    expect(html).toContain('Ligar ao consulado');
    expect(html).toContain('autoSaveConnected');
  });
});

describe('a document of the checklist', () => {
  it('is a row that opens its own screen: its name, its note, its status', () => {
    const html = renderToStaticMarkup(<DocumentListRow doc={doc({ status: 'needs_correction' })} done={false} uploadedLabel="Enviado" onOpen={noop} />);
    expect(html).toContain('Passaporte');
    expect(html).toContain('Validade mínima');
    expect(html).toContain('docStatusNeedsCorrection');
    expect(html).toContain('ui-list-chevron');
  });

  it('marks a validated document with the green of its status, and a done one with the accent', () => {
    expect(renderToStaticMarkup(<DocumentListRow doc={doc({ status: 'validated' })} done uploadedLabel="" onOpen={noop} />)).toContain('journey-validated');
    expect(renderToStaticMarkup(<DocumentListRow doc={doc({ status: 'approved' })} done uploadedLabel="" onOpen={noop} />)).toContain('ui-list-icon--accent');
  });

  const detail = (document: JourneyDocumentData, completable = false) => renderToStaticMarkup(
    <DocumentDetail
      doc={document} levelLabel="Nível 1: Origem" uploadedLabel="Enviado" analyzing={false} completable={completable}
      onView={noop} onUpload={noop} onAnalyze={noop} onTogglePin={noop} onToggleDone={noop} onDelete={noop}
    />,
  );

  it('offers viewing and re-analysing only once there is a file, and uploading one when there is not', () => {
    const withFile = detail(doc());
    expect(withFile).toContain('>view<');
    expect(withFile).toContain('reanalyse');
    expect(withFile).toContain('editReupload');
    const without = detail(doc({ image_url: null }));
    expect(without).not.toContain('>view<');
    expect(without).not.toContain('reanalyse');
    expect(without).toContain('>upload<');
  });

  it('lets the member tick off a level 2 document, and a level 1 one is approved by the analysis alone', () => {
    expect(detail(doc({ level: 2 }), true)).toContain('>completed<');
    expect(detail(doc())).not.toContain('>completed<');
  });

  it('shows the assistant\'s note and each of its suggestions whole, never folded', () => {
    const html = detail(doc({ ai_feedback: 'A apostila está cortada.', ai_suggestions: ['Digitaliza a página inteira', 'Confirma a data'] }));
    expect(html).toContain('panfiloAnalysis');
    expect(html).toContain('A apostila está cortada.');
    expect(html).toContain('Digitaliza a página inteira');
    expect(html).toContain('Confirma a data');
  });

  it('draws the pin with its words in both states', () => {
    expect(detail(doc({ is_pinned: true }))).toContain('jnyUnpin');
    expect(detail(doc({ is_pinned: false }))).toContain('jnyPin');
  });
});

describe('the rows of the tools\' lists', () => {
  const Icon = () => <svg />;

  it('a topic row names the screen it opens: label, note, quiet value, chevron', () => {
    const html = renderToStaticMarkup(<TopicRow icon={Icon} label="Despesas" note="3 lançamentos" value="3" onOpen={noop} />);
    expect(html).toContain('Despesas');
    expect(html).toContain('3 lançamentos');
    expect(html).toContain('ui-list-value ui-list-value--quiet');
    expect(html).toContain('ui-list-chevron');
  });

  it('a choice that cannot be taken is disabled, and the chosen one carries a check and is pressed', () => {
    const off = renderToStaticMarkup(<ChoiceRow icon={Icon} label="Asilo" chosen={false} disabled onChoose={noop} />);
    expect(off).toContain('disabled=""');
    const chosen = renderToStaticMarkup(<ChoiceRow icon={Icon} label="Imigração" chosen onChoose={noop} />);
    expect(chosen).toContain('aria-pressed="true"');
    expect(chosen).toContain('ui-list-icon--accent');
  });
});
