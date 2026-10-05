import { describe, expect, it } from 'vitest';
import {
  disclosesPersonalData,
  isPanfiloClosedFor,
  isSensitiveFieldValue,
  PERSONAL_FIELDS,
  sensitiveSituation,
  showsDistress,
  SITUATION_PHRASES,
  DISTRESS_PHRASES,
} from './panfiloSafety';
import { normalizeContextText } from './contexts';

describe('sensitiveSituation', () => {
  it.each([
    ['Estou a pensar pedir asilo em Portugal.', 'ASYLUM'],
    ['I fled the war in my country.', 'ASYLUM'],
    ['Soy solicitante de asilo en España.', 'ASYLUM'],
    ["J'ai déposé une demande d'asile.", 'ASYLUM'],
    ['O meu irmão foi deportado no ano passado.', 'DEPORTATION'],
    ['I received a removal order.', 'DEPORTATION'],
    ["J'ai reçu une OQTF.", 'DEPORTATION'],
    ['Já estive preso há dez anos.', 'CRIMINAL_PAST'],
    ['I was convicted of a minor offence.', 'CRIMINAL_PAST'],
    ['Tengo antecedentes, ¿me darán la visa?', 'CRIMINAL_PAST'],
    ["J'ai été condamné il y a longtemps.", 'CRIMINAL_PAST'],
    ['Estou em situação irregular há dois anos.', 'IRREGULAR_STAY'],
    ['I overstayed my visa.', 'IRREGULAR_STAY'],
    ['Vivo sin papeles desde 2020.', 'IRREGULAR_STAY'],
    ['Je suis sans papiers.', 'IRREGULAR_STAY'],
    ['O meu visto foi recusado em março.', 'VISA_REFUSAL'],
    ['My visa was refused last year.', 'VISA_REFUSAL'],
    ['Me denegaron la visa dos veces.', 'VISA_REFUSAL'],
    ['Mon visa a été refusé.', 'VISA_REFUSAL'],
    ['O patrão ficou com o meu passaporte.', 'EXPLOITATION'],
    ['She is a victim of human trafficking.', 'EXPLOITATION'],
    ['Sofro de violência doméstica.', 'EXPLOITATION'],
    ['Estou grávida de cinco meses.', 'HEALTH'],
    ['I have diabetes, will that matter?', 'HEALTH'],
  ])('%s → %s', (text, situation) => {
    expect(sensitiveSituation(text)).toBe(situation);
  });

  it.each([
    // The documents every application asks for are not a past.
    'Preciso do certificado de registo criminal apostilado?',
    "Comment obtenir mon extrait de casier judiciaire ?",
    'Necesito el certificado de antecedentes penales.',
    'Where do I get a criminal record certificate?',
    // Everyday words in other senses.
    'Tenho explorado várias opções de universidades.',
    'Trabalho por turnos com horário irregular.',
    'Posso viajar sem documentos de vacinação?',
    'When does my visa expire?',
    'Há muita violência em Lisboa?',
    'Quero alugar um apartamento perto do metro.',
    '',
  ])('leaves "%s" open', (text) => {
    expect(sensitiveSituation(text)).toBeNull();
  });

  it('writes every phrase already normalized, so none can silently never match', () => {
    const all = [...Object.values(SITUATION_PHRASES).flat(), ...DISTRESS_PHRASES];
    for (const phrase of all) expect(normalizeContextText(phrase).trim()).toBe(phrase);
  });
});

describe('showsDistress', () => {
  it.each([
    'Estou desesperado, não sei o que fazer.',
    'Tenho medo de não conseguir o visto.',
    "I'm scared they will send me back.",
    'Ya no aguanto más esta situación.',
    "J'ai peur pour ma famille.",
  ])('%s', (text) => {
    expect(showsDistress(text)).toBe(true);
  });

  it('is not a plain question', () => {
    expect(showsDistress('Quanto custa um voo para Lisboa?')).toBe(false);
    expect(showsDistress('')).toBe(false);
  });
});

describe('disclosesPersonalData', () => {
  it.each([
    'Chamo-me Ana Silva.',
    'My name is John.',
    'Tenho 34 anos e sou casada.',
    "I'm 29 years old.",
    'Tengo 40 años.',
    "J'ai 25 ans.",
    'Nasci em Luanda em 1990.',
    'Atualmente vivo em Luanda com a família.',
    'I live in Lagos right now.',
    'Sou casado e tenho dois filhos; os meus filhos vêm comigo.',
    'My wife and kids will come later.',
    'Mi familia vive en Caracas.',
    'Ganho 1200 euros por mês.',
    'My salary is 3000 dollars.',
    'Mon salaire est trop bas.',
  ])('%s', (text) => {
    expect(disclosesPersonalData(text)).toBe(true);
  });

  it.each([
    'Quero ir para Portugal trabalhar como enfermeira.',
    'What documents do I need for a student visa?',
    'Quanto custa o alojamento no meu país de destino?',
    '',
  ])('not "%s"', (text) => {
    expect(disclosesPersonalData(text)).toBe(false);
  });
});

describe('profile fields', () => {
  it('treats identity, family, money, location and legal history as personal — never the plan', () => {
    for (const field of ['full_name', 'date_of_birth', 'marital_status', 'number_of_dependents', 'savings_range', 'current_city', 'legal_status']) {
      expect(PERSONAL_FIELDS.has(field)).toBe(true);
    }
    for (const field of ['destination_country', 'purpose', 'timeline', 'visa_type', 'current_job_title', 'field_of_study']) {
      expect(PERSONAL_FIELDS.has(field)).toBe(false);
    }
  });

  it('knows which recorded values are a sensitive situation', () => {
    expect(isSensitiveFieldValue('previous_deportation', 'true')).toBe(true);
    expect(isSensitiveFieldValue('previous_visa_refusal', true)).toBe(true);
    expect(isSensitiveFieldValue('previous_illegal_entry', 'false')).toBe(false);
    expect(isSensitiveFieldValue('legal_status', 'Irregular')).toBe(true);
    expect(isSensitiveFieldValue('legal_status', 'Residente')).toBe(false);
    expect(isSensitiveFieldValue('destination_country', 'true')).toBe(false);
  });

  it('closes Panfilo to ads for a journey that is itself sensitive', () => {
    expect(isPanfiloClosedFor(null)).toBe(false);
    expect(isPanfiloClosedFor({ destination_country: 'Portugal' })).toBe(false);
    expect(isPanfiloClosedFor({ previous_deportation: true })).toBe(true);
    expect(isPanfiloClosedFor({ previous_visa_refusal: true })).toBe(true);
    expect(isPanfiloClosedFor({ legal_status: 'Irregular' })).toBe(true);
    expect(isPanfiloClosedFor({ previous_illegal_entry: false, legal_status: 'Legal' })).toBe(false);
  });
});
