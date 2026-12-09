import { describe, expect, it } from 'vitest';
import { parseDocumentReview } from './panfiloDocumentReview';
import { BRAIN_MAX_CHARS } from './panfiloBrain';
import {
  buildDiscoveryFastSystemPrompt,
  getAiLanguageName,
  getDiscoveryOpening,
  isDiscoveryUnderstandingConfirmed,
  isPanfiloLanguage,
} from './panfiloDiscovery';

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

// The browser (/api/chat) and the Worker (/api/ai/turn) both build Panfilo's prompt with these
// functions; when it moved here it was proven byte-identical to the page's inline version.

const CONFIRMED = [
  { role: 'assistant' as const, content: 'Percebes como funciona? [YESNO_CHECK][/YESNO_CHECK]' },
  { role: 'user' as const, content: ' Sim ' },
];

const JOB = '/jobs/2b7c3e3a-1d2f-4c5b-9a8e-7f6d5c4b3a21';

const build = (overrides: Partial<Parameters<typeof buildDiscoveryFastSystemPrompt>[0]> = {}) =>
  buildDiscoveryFastSystemPrompt({
    language: 'pt',
    conversation: [{ role: 'user', content: 'Olá' }],
    profile: null,
    documents: [],
    brain: [],
    ...overrides,
  });

describe('discovery prompt', () => {
  it('speaks as part of HIMMIH TRIP and lists what we do when asked about capabilities', () => {
    const prompt = build();
    expect(prompt).toContain('VOZ INCLUSIVA');
    expect(prompt).toContain('nós, nosso/nossa, vamos');
    expect(prompt).toContain('O QUE FAZEMOS JUNTOS');
    expect(prompt).toContain('Modo PANFILO.ai');
    expect(prompt).toContain('fazes parte desta plataforma');
    expect(prompt).toContain('Perfil Profissional (CV)');
    expect(prompt).toContain('nesta conversa');
  });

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

  it('shows each document by its id with whether the AI review approved it, and has Panfilo raise a document to fix on its own', () => {
    const prompt = build({
      documents: [{ id: 'd-1', title: 'Passaporte', level: 1, status: 'approved', image_url: 'k', is_completed: true, ai_verified: true }],
    });
    expect(prompt).toContain('{"id":"d-1","title":"Passaporte","level":1,"status":"approved","uploaded":true,"completed":true,"ai_verified":true}');
    expect(prompt).toContain('é o estado real, mesmo que o utilizador não fale dele');
    expect(prompt).toContain('Se um documento enviado está needs_correction ou rejected, diz-lho por iniciativa própria, uma vez');
  });

  it('knows the platform from the first message — nothing waits for the check, a destination or a purpose', () => {
    const prompt = build();
    expect(prompt).toContain('[Empregos](/jobs)');
    expect(prompt).toContain('[Alojamento](/accommodations)');
    expect(prompt).toContain('COMO RECOMENDAR A HIMMIH TRIP');
    expect(prompt).toContain('o perfil guardado nunca decide o que recomendas');
    expect(prompt).not.toContain('ENCONTRADO NA HIMMIH TRIP PARA');
  });

  it('tells the model, right after the saved profile, that the profile played no part in what was found', () => {
    // Production, 2026-10-06: profile "Portugal / Soldador", the user asked "tem empregos?" and was
    // told nothing fit "o teu destino, Portugal" — with 9 open jobs, none of them linked.
    const prompt = build({
      profile: { destination_country: 'Portugal', current_job_title: 'Soldador' },
      platform: {
        needs: ['jobs'],
        items: [{ kind: 'job', title: 'Pedreiro (M/F)', link: JOB, facts: ['Paris, França'] }],
        spread: [{ need: 'jobs', total: 9, capped: false, places: [{ where: 'Paris, França', count: 5 }, { where: 'Cabinda, Angola', count: 4 }] }],
      },
    });
    const found = prompt.slice(prompt.indexOf('ENCONTRADO NA HIMMIH TRIP PARA'));
    expect(prompt).toMatch(/Perfil preenchido: \{[^\n]*"destination_country":"Portugal"/);
    expect(prompt.indexOf('ENCONTRADO NA HIMMIH TRIP PARA')).toBeGreaterThan(prompt.indexOf('Perfil preenchido:'));
    expect(found).toContain('O perfil guardado não entrou na procura e não serve para filtrar, esconder ou afastar nenhum destes itens.');
    expect(found).toContain('- Vagas de emprego abertas na plataforma, em todos os lugares: 9 — Paris, França (5); Cabinda, Angola (4).');
  });

  it('lists what was found for this message at the end, with the state, links exactly as given', () => {
    const prompt = build({
      platform: { needs: ['jobs'], items: [{ kind: 'job', title: 'Pedreiro (M/F)', link: JOB, facts: ['Paris, França', 'Obras SA (verificada)'] }] },
    });
    expect(prompt).toContain(`- Vaga: [Pedreiro (M/F)](${JOB}) — Paris, França · Obras SA (verificada)`);
    expect(prompt.indexOf('ENCONTRADO NA HIMMIH TRIP PARA')).toBeGreaterThan(prompt.indexOf('ESTADO ATUAL'));
  });

  it('says so when it looked and nothing fits, so Panfilo never invents an item', () => {
    const prompt = build({ platform: { needs: ['jobs', 'housing'], items: [] } });
    expect(prompt).toContain('- Procurei vagas de emprego para o que o utilizador disse e não há nenhum que corresponda.');
    expect(prompt).toContain('- Procurei alojamento para o que o utilizador disse e não há nenhum que corresponda.');
  });

  it('carries the admin brain whole, in the order it was written, between the rules and the user state', () => {
    const long = 'Regra longa. '.repeat(600); // ~7,800 characters — far beyond the old 1,200 cut
    const prompt = build({
      brain: [
        { id: 'b', title: 'Segunda', category: 'visa_rule', content: long, created_at: '2026-02-01T00:00:00Z' },
        { id: 'a', title: 'Primeira', category: 'update', content: 'Lei nova em vigor.', created_at: '2026-01-01T00:00:00Z' },
      ],
    });
    expect(prompt).toContain(long.trim());
    expect(prompt.indexOf('[UPDATE: Primeira]\nLei nova em vigor.')).toBeLessThan(prompt.indexOf('[VISA_RULE: Segunda]'));
    const section = prompt.indexOf('INSTRUÇÕES DO ADMINISTRADOR (Panfilo.ai Brain)');
    expect(section).toBeGreaterThan(prompt.indexOf('COMO RECOMENDAR A HIMMIH TRIP'));
    expect(section).toBeLessThan(prompt.indexOf('ESTADO ATUAL'));
  });

  it('leaves out an instruction that does not fit the budget whole, never a piece of it', () => {
    const prompt = build({
      brain: [
        { id: 'a', title: 'Enorme', category: 'memory', content: 'z'.repeat(BRAIN_MAX_CHARS), created_at: '2026-01-01T00:00:00Z' },
        { id: 'b', title: 'Curta', category: 'general', content: 'Sê breve.', created_at: '2026-01-02T00:00:00Z' },
      ],
    });
    expect(prompt).not.toContain('Enorme');
    expect(prompt).not.toContain('zzzz');
    expect(prompt).toContain('[GENERAL: Curta]\nSê breve.');
  });

  it('carries the user’s date and time in the state section, never in their message', () => {
    const prompt = build({ now: 'segunda-feira, 5 de outubro de 2026, 02:28 (Europe/Lisbon)' });
    expect(prompt).toContain('Data e hora atuais do utilizador: segunda-feira, 5 de outubro de 2026, 02:28 (Europe/Lisbon).');
    expect(prompt.indexOf('Data e hora atuais')).toBeGreaterThan(prompt.indexOf('ESTADO ATUAL'));
    expect(build()).not.toContain('Data e hora atuais');
  });

  it('tells Panfilo the conversation beats a stale profile value, and to finish its sentences', () => {
    const prompt = build();
    expect(prompt).toContain('acredita no utilizador, regista o novo valor com [FIELD_SET]');
    expect(prompt).toContain('Escreve sempre frases completas');
  });

  it('has no brain section at all when the brain is empty', () => {
    const prompt = build();
    expect(prompt).not.toContain('INSTRUÇÕES DO ADMINISTRADOR');
    expect(prompt).toContain('a não ser que o utilizador o peça.\n\nESTADO ATUAL');
  });

  it('answers in the account language, falling back to English and Portuguese like the page', () => {
    expect(build({ language: 'fr' })).toContain('Responde em French;');
    expect(getAiLanguageName('de')).toBe('English');
    expect(getDiscoveryOpening('es')).toContain('Somos Panfilo.ai');
    expect(getDiscoveryOpening('de')).toContain('Somos o Panfilo.ai');
    // Modo PANFILO.ai: the opening says we ask specialists for quotes — only with the member's confirmation.
    expect(getDiscoveryOpening('pt')).toContain('pedimos-lhe propostas por ti, sempre com a tua confirmação');
    expect(getDiscoveryOpening('en')).toContain('we ask specialists for quotes on your behalf, always with your confirmation');
    expect(getDiscoveryOpening('fr')).toContain('nous lui demandons des propositions pour vous, toujours avec votre confirmation');
    expect(getDiscoveryOpening('es')).toContain('le pedimos propuestas por ti, siempre con tu confirmación');
    expect(isPanfiloLanguage('es')).toBe(true);
    expect(isPanfiloLanguage('toString')).toBe(false);
  });
});
