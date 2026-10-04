import { describe, expect, it } from 'vitest';
import { CONTEXT_PHRASES, detectAdContexts, feedItemText, normalizeContextText } from './contexts';

/**
 * Contexts decide which advertisers may appear next to a piece of content. A false positive shows
 * an ad beside unrelated content and bills for it, so the ambiguous words are asserted NOT to fire.
 */

describe('detectAdContexts', () => {
  it('recognises each context in the four app languages', () => {
    expect(detectAdContexts('Alguém sabe de voos baratos para Lisboa?')).toContain('FLIGHTS');
    expect(detectAdContexts('Looking for an apartment near the university')).toEqual(
      expect.arrayContaining(['ACCOMMODATION', 'INTERNATIONAL_EDUCATION']),
    );
    expect(detectAdContexts('¿Cómo pido el permiso de residencia?')).toContain('IMMIGRATION_SERVICES');
    expect(detectAdContexts("Je veux étudier à l'étranger l'année prochaine")).toContain('STUDY_ABROAD');
    expect(detectAdContexts('Melhor forma de enviar dinheiro para Angola')).toContain('MONEY_TRANSFER');
    expect(detectAdContexts('Comprei um cartão SIM no aeroporto')).toEqual(
      expect.arrayContaining(['TELECOMMUNICATIONS', 'FLIGHTS']),
    );
    expect(detectAdContexts('Tenho uma oferta de emprego em Madrid')).toContain('WORK_ABROAD');
    expect(detectAdContexts('Curso de português para estrangeiros')).toContain('LANGUAGE_COURSES');
  });

  it('does not fire on ambiguous everyday words', () => {
    // "visto" is also "seen"; "visa" is also "aims"; "dele" is "his"; "mudar para" is "switch to";
    // "cambio" is any change in Spanish.
    expect(detectAdContexts('Tenho visto muitos posts sobre isto')).not.toContain('IMMIGRATION_SERVICES');
    expect(detectAdContexts('O projeto visa apoiar as famílias')).not.toContain('IMMIGRATION_SERVICES');
    expect(detectAdContexts('O carro dele avariou')).not.toContain('LANGUAGE_COURSES');
    expect(detectAdContexts('Vou mudar para o modo escuro')).not.toContain('RELOCATION');
    expect(detectAdContexts('Fue un gran cambio en mi vida')).not.toContain('MONEY_TRANSFER');
  });

  it('matches whole words only', () => {
    // "voo" must not match inside another word.
    expect(detectAdContexts('voodoo')).not.toContain('FLIGHTS');
    expect(detectAdContexts('hotelaria')).not.toContain('ACCOMMODATION');
  });

  it('is limited to the categories the database lists as active', () => {
    const allowed = new Set(['TOURISM']);
    expect(detectAdContexts('voos e férias na praia', allowed)).toEqual(['TOURISM']);
  });

  it('returns nothing for empty text', () => {
    expect(detectAdContexts('')).toEqual([]);
    expect(detectAdContexts('   ')).toEqual([]);
  });

  it('holds only normalized phrases, so every one of them can actually match', () => {
    for (const [code, phrases] of Object.entries(CONTEXT_PHRASES)) {
      for (const phrase of phrases) {
        expect(normalizeContextText(phrase).trim(), `${code}: "${phrase}"`).toBe(phrase);
      }
    }
  });
});

describe('feedItemText', () => {
  it('reads the visible text of a post, without its markup', () => {
    const text = feedItemText({ type: 'post', title: 'Mudança', content: '<p>Procuro <b>alojamento</b> em Lisboa</p>' });
    expect(text).toContain('alojamento');
    expect(text).not.toContain('<');
  });

  it('reads nested posts and events, bounded', () => {
    const text = feedItemText({ type: 'event_group', events: [{ title: 'Feira de universidades' }, { title: 'Workshop' }] });
    expect(detectAdContexts(text)).toEqual(expect.arrayContaining(['INTERNATIONAL_EDUCATION', 'TRAINING']));
    expect(feedItemText({ content: 'x'.repeat(10_000) }).length).toBeLessThanOrEqual(3000);
  });

  it('ignores anything that is not an object', () => {
    expect(feedItemText(null)).toBe('');
    expect(feedItemText('post')).toBe('');
  });
});
