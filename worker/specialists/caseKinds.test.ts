import { describe, expect, it } from 'vitest';
import { foldWords } from '../jobs/matching';
import { CASE_KINDS, caseNamedIn, caseOfPlan, caseOfVisa, isCaseKind, sessionFit } from './caseKinds';

describe('the member\'s case, as their plan says it', () => {
  it('reads the goal the member chose, in the panel\'s own words', () => {
    expect(caseOfPlan({ goal_type: 'Trabalho' })).toEqual({ kind: 'work', source: 'goal' });
    expect(caseOfPlan({ goal_type: 'Estudo' })).toEqual({ kind: 'study', source: 'goal' });
    expect(caseOfPlan({ goal_type: 'Reagrupamento Familiar' })).toEqual({ kind: 'family', source: 'goal' });
    expect(caseOfPlan({ goal_type: 'Investimento' })).toEqual({ kind: 'business', source: 'goal' });
    expect(caseOfPlan({ goal_type: 'Turismo' })).toEqual({ kind: 'tourism', source: 'goal' });
  });

  it('reads it in the other languages of the app, and the more specific name wins', () => {
    expect(caseNamedIn('Work')).toBe('work');
    expect(caseNamedIn('Études')).toBe('study');
    expect(caseNamedIn('Reunificación familiar')).toBe('family');
    expect(caseNamedIn('Retraite')).toBe('retirement');
    expect(caseNamedIn('Trabalho remoto')).toBe('nomad');
    expect(caseNamedIn('Estudo e trabalho')).toBe('study');
    expect(caseNamedIn('Abrir uma empresa')).toBe('business');
    expect(caseNamedIn('')).toBeNull();
    expect(caseNamedIn('Portugal')).toBeNull();
  });

  it('falls back to the visa — its words, then a Portuguese D-visa code — and then to the purpose', () => {
    expect(caseOfPlan({ goal_type: '', visa_type: 'Visto de trabalho (D1)' })).toEqual({ kind: 'work', source: 'visa' });
    expect(caseOfPlan({ goal_type: null, visa_type: 'D7' })).toEqual({ kind: 'retirement', source: 'visa' });
    expect(caseOfPlan({ visa_type: 'Visto D8' })).toEqual({ kind: 'nomad', source: 'visa' });
    expect(caseOfPlan({ visa_type: 'D-4' })).toEqual({ kind: 'study', source: 'visa' });
    expect(caseOfPlan({ visa_type: 'D 6' })).toEqual({ kind: 'family', source: 'visa' });
    expect(caseOfPlan({ visa_type: 'Golden Visa' })).toEqual({ kind: 'business', source: 'visa' });
    expect(caseOfPlan({ visa_type: 'CPLP', purpose: 'Quero juntar-me à minha esposa em Lisboa' })).toEqual({ kind: 'family', source: 'purpose' });
    // A code inside another word is no visa code.
    expect(caseOfVisa('ID1234')).toBeNull();
    expect(caseOfVisa('D9')).toBeNull();
  });

  it('says nothing when the plan says nothing: a case is never guessed', () => {
    expect(caseOfPlan(null)).toBeNull();
    expect(caseOfPlan({ goal_type: 'Ainda não sei', visa_type: 'Em avaliação', purpose: '' })).toBeNull();
  });

  it('knows its own codes', () => {
    expect(CASE_KINDS).toEqual(['nomad', 'family', 'study', 'business', 'retirement', 'tourism', 'work']);
    expect(isCaseKind('study')).toBe(true);
    expect(isCaseKind('estudo')).toBe(false);
  });
});

describe('what a video session is about, for a case', () => {
  const words = (text: string) => foldWords(text);

  it('a session that names the case\'s topics fits the case', () => {
    expect(sessionFit(words('Preparar a entrevista de emprego'), 'work')).toBe('case');
    expect(sessionFit(words('Revisão do currículo e LinkedIn'), 'work')).toBe('case');
    expect(sessionFit(words('Candidatura à universidade e carta de motivação'), 'study')).toBe('case');
    expect(sessionFit(words('Reagrupamento familiar: o que preparar'), 'family')).toBe('case');
    expect(sessionFit(words('Abrir empresa e fiscalidade em Portugal'), 'business')).toBe('case');
    expect(sessionFit(words('Coworking e vida de nómada digital'), 'nomad')).toBe('case');
  });

  it('a session about the visa or the residence helps any case; about something else, none', () => {
    expect(sessionFit(words('Consulta de visto por vídeo'), 'study')).toBe('immigration');
    expect(sessionFit(words('Autorização de residência na AIMA'), null)).toBe('immigration');
    expect(sessionFit(words('Marketing para pequenas lojas'), 'work')).toBeNull();
    // "Consulta" alone is no consulate.
    expect(sessionFit(words('Consulta de marketing'), 'work')).toBeNull();
  });

  it('a session whose words say neither is about the specialist\'s own area', () => {
    expect(sessionFit(words('Sessão de mentoria'), 'work', ['internationalCareer'])).toBe('case');
    expect(sessionFit(words('Sessão de mentoria'), 'work', ['expatCoaching'])).toBe('immigration');
    expect(sessionFit(words('Sessão de mentoria'), 'work', ['marketing'])).toBeNull();
    expect(sessionFit(words('Sessão de mentoria'), null, ['internationalCareer'])).toBeNull();
  });
});
