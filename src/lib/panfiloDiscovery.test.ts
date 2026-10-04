import { describe, expect, it } from 'vitest';
import { parseDocumentReview } from './panfiloDocumentReview';

describe('parseDocumentReview', () => {
  it('accepts the documented JSON (also inside a code fence) and bounds it', () => {
    expect(parseDocumentReview('```json\n{"status":"needs_correction","feedback":" Falta a página 2 ","suggestions":["Envia a página 2", 3, ""]}\n```'))
      .toEqual({ status: 'needs_correction', feedback: 'Falta a página 2', suggestions: ['Envia a página 2'] });
    expect(parseDocumentReview(JSON.stringify({ status: 'approved', feedback: 'ok', suggestions: Array(20).fill('x') }))!.suggestions).toHaveLength(10);
  });

  it('refuses anything that is not a verdict', () => {
    expect(parseDocumentReview('Parece bom!')).toBeNull();
    expect(parseDocumentReview('{"status":"maybe","feedback":"x"}')).toBeNull();
    expect(parseDocumentReview('{"status":"approved","feedback":"   "}')).toBeNull();
    expect(parseDocumentReview(undefined)).toBeNull();
  });
});
import {
  buildDiscoveryFastSystemPrompt,
  formatBrainInstructions,
  getAiLanguageName,
  getDiscoveryOpening,
  isDiscoveryCatalogRelevant,
  isDiscoveryUnderstandingConfirmed,
  isPanfiloLanguage,
  type DiscoveryCatalog,
} from './panfiloDiscovery';

// The browser (/api/chat) and the Worker (/api/ai/turn) both build Panfilo's prompt with these
// functions; when it moved here it was proven byte-identical to the page's inline version.

const CONFIRMED = [
  { role: 'assistant' as const, content: 'Percebes como funciona? [YESNO_CHECK][/YESNO_CHECK]' },
  { role: 'user' as const, content: ' Sim ' },
];

const CATALOG: DiscoveryCatalog = {
  groups: Array.from({ length: 10 }, (_, i) => ({ id: `g${i}`, name: `Grupo ${i}`, category: null })),
  specialists: [{ id: 's1', name: 'Advogada', categories: ['vistos'], address: 'Lisboa' }],
  scholarships: [],
  jobs: [],
};

const build = (overrides: Partial<Parameters<typeof buildDiscoveryFastSystemPrompt>[0]> = {}) =>
  buildDiscoveryFastSystemPrompt({
    language: 'pt',
    conversation: [{ role: 'user', content: 'Olá' }],
    profile: null,
    documents: [],
    catalog: null,
    brainInstructions: '',
    ...overrides,
  });

describe('discovery prompt', () => {
  it('records the understanding check from the conversation, in any language', () => {
    expect(isDiscoveryUnderstandingConfirmed(CONFIRMED)).toBe(true);
    expect(isDiscoveryUnderstandingConfirmed([CONFIRMED[0], { role: 'user', content: 'Oui' }])).toBe(true);
    expect(isDiscoveryUnderstandingConfirmed([CONFIRMED[0], { role: 'user', content: 'Não' }])).toBe(false);
    expect(build({ conversation: CONFIRMED })).toContain('Verificação inicial concluída: sim.');
    expect(build()).toContain('Verificação inicial concluída: não.');
  });

  it('shows only filled whitelisted profile fields, keeping false and 0', () => {
    const prompt = build({ profile: { full_name: 'Ana', nationality: '', has_sponsor: false, number_of_dependents: 0, internal_note: 'x' } });
    expect(prompt).toContain('Perfil preenchido: {"full_name":"Ana","number_of_dependents":0,"has_sponsor":false}.');
  });

  it('keeps feedback only for documents that still need work', () => {
    const prompt = build({
      documents: [
        { title: 'Passaporte', level: 1, status: 'approved', image_url: 'k', is_completed: true, ai_feedback: 'bom' },
        { title: 'Extrato', level: 1, status: 'rejected', image_url: null, is_completed: false, ai_feedback: 'ilegível', ai_suggestions: ['a', 'b', 'c', 'd'] },
      ],
    });
    expect(prompt).toContain('{"title":"Passaporte","level":1,"status":"approved","uploaded":true,"completed":true}');
    expect(prompt).toContain('{"title":"Extrato","level":1,"status":"rejected","uploaded":false,"completed":false,"analysis":"ilegível","corrections":["a","b","c"]}');
    expect(build()).toContain('Documentos existentes: nenhum ainda.');
  });

  it('sends the catalog only once Panfilo can recommend from it, trimmed', () => {
    const profile = { destination_country: 'Portugal', purpose: 'Estudar' };
    expect(isDiscoveryCatalogRelevant(CONFIRMED, profile)).toBe(true);
    expect(isDiscoveryCatalogRelevant(CONFIRMED, { destination_country: 'Portugal' })).toBe(false);
    expect(isDiscoveryCatalogRelevant([{ role: 'user', content: 'Sim' }], profile)).toBe(false);

    const prompt = build({ conversation: CONFIRMED, profile, catalog: CATALOG });
    expect(prompt).toContain('"g7"');
    expect(prompt).not.toContain('"g8"');
    expect(prompt).not.toContain('Lisboa');
    expect(build({ catalog: CATALOG })).toContain('Catálogo interno disponível: ainda não é necessário nesta fase');
  });

  it('embeds at most 1,200 characters of the admin brain, whitespace collapsed', () => {
    const brain = formatBrainInstructions([{ title: 'Longo', category: 'regra', content: 'x'.repeat(5_000) }]);
    const line = build({ brainInstructions: brain }).split('\n').find((l) => l.startsWith('Instruções administrativas adicionais:'))!;
    const embedded = line.slice('Instruções administrativas adicionais: '.length, -1);
    expect(embedded.length).toBe(1_200);
    expect(embedded.startsWith('--- INSTRUÇÕES ADICIONAIS DO CÉREBRO (PANFILO.AI BRAIN) ---')).toBe(true);
    expect(build()).toContain('Instruções administrativas adicionais: nenhuma.');
    expect(formatBrainInstructions([])).toBe('');
  });

  it('answers in the account language, falling back to English and Portuguese like the page', () => {
    expect(build({ language: 'fr' })).toContain('Responde em French;');
    expect(getAiLanguageName('de')).toBe('English');
    expect(getDiscoveryOpening('es')).toContain('Soy Panfilo.ai');
    expect(getDiscoveryOpening('de')).toContain('Eu sou o Panfilo.ai');
    expect(isPanfiloLanguage('es')).toBe(true);
    expect(isPanfiloLanguage('toString')).toBe(false);
  });
});
