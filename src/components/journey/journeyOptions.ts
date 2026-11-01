/**
 * The profile's multiple-choice answers are stored as the Portuguese words they were first written
 * with (the assistant's prompts and the saved profiles read them): this names the dictionary key that
 * says each one on screen, so a member sees it in their own language while what is saved stays as it is.
 */
const STORED_OPTION_KEYS: Record<string, string> = {
  'Solteiro(a)': 'single',
  'Casado(a)': 'married',
  'Divorciado(a)': 'divorced',
  'Viúvo(a)': 'widowed',
  'União Estável': 'civilUnion',
  Legal: 'jnyLegalLawful',
  Turista: 'jnyLegalTourist',
  Irregular: 'jnyLegalIrregular',
  Residente: 'jnyLegalResident',
  Outro: 'jnyOther',
  'Ensino Médio': 'jnyEduHighSchool',
  'Ensino Superior': 'bachelorsDegreeOption',
  Bacharelado: 'jnyEduBachelor',
  Mestrado: 'mestrado',
  Doutorado: 'jnyEduDoctorate',
  'Curso Técnico': 'technicalCourse',
  Estudo: 'catStudy',
  Trabalho: 'catWork',
  Turismo: 'tourism',
  'Reagrupamento Familiar': 'interestFamily',
  Investimento: 'interestInvestment',
  Urgente: 'urgent',
  '3 meses': 'jnyTimeline3',
  '6 meses': 'jnyTimeline6',
  '1 ano+': 'jnyTimeline12',
  Planejamento: 'planning',
  'Documentação': 'documentationStatus',
  'Visto Aplicado': 'visaApplied',
  Aprovado: 'approved',
  'Em Viagem': 'travelling',
};

/** A stored answer in the reader's language; a value that is not one of the known answers is shown as written. */
export const storedOptionLabel = (value: string, t: (key: string) => string): string => {
  const key = STORED_OPTION_KEYS[value];
  return key ? t(key) : value;
};
