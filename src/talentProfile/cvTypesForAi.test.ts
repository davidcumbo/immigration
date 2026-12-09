import { describe, expect, it } from 'vitest';
import { OFFERED_STYLES } from './styles';
import { CV_INTERNATIONAL_MODELS, listCvTypesForModel, suggestCvTypeForJob } from './cvTypesForAi';

describe('cvTypesForAi', () => {
  it('exposes approaches, international models and every offered visual style', () => {
    const catalogue = listCvTypesForModel();
    expect(catalogue.approaches).toHaveLength(5);
    expect(catalogue.international_models.length).toBe(CV_INTERNATIONAL_MODELS.length);
    expect(catalogue.international_models.map((row) => row.id)).toEqual(
      expect.arrayContaining([
        'europass', 'american', 'canadian', 'brazilian', 'russian', 'chinese', 'japanese',
        'british', 'french', 'german', 'student_international', 'academic_cv',
      ]),
    );
    expect(catalogue.styles.map((row) => row.id).sort()).toEqual(
      OFFERED_STYLES.map((row) => row.id).slice().sort(),
    );
  });

  it('suggests national models and matching visual styles by destination', () => {
    const pt = suggestCvTypeForJob({
      title: 'Enfermeira',
      country_code: 'PT',
      description: 'Cuidados hospitalares e triagem.',
      skills: ['triagem'],
    });
    expect(pt.international_model.id).toMatch(/iberian|europass/);
    expect(pt.recommended.template_id).toMatch(/eu_|classic_sidebar|af_/);

    const ca = suggestCvTypeForJob({
      title: 'Software Engineer',
      country_code: 'CA',
      description: 'Backend services.',
      audience: 'emigrant',
    });
    expect(ca.international_model.id).toBe('canadian');
    expect(ca.recommended.template_id).toBe('ca_classic');

    const us = suggestCvTypeForJob({
      title: 'Product Designer',
      country_code: 'US',
      description: 'UX and creative product work.',
    });
    expect(us.international_model.id).toBe('american');
    expect(us.recommended.template_id).toBe('us_modern');
    expect(us.international_model.photo).toBe('no');

    expect(suggestCvTypeForJob({ title: 'Engineer', country_code: 'JP' }).international_model.id).toBe('japanese');
    expect(suggestCvTypeForJob({ title: 'Manager', country_code: 'CN' }).international_model.id).toBe('chinese');
    expect(suggestCvTypeForJob({ title: 'Специалист', country_code: 'RU' }).international_model.id).toBe('russian');
    expect(suggestCvTypeForJob({ title: 'Analista', country_code: 'BR' }).international_model.id).toBe('brazilian');
  });

  it('suggests academic / student models and executive approach when the role asks for them', () => {
    const research = suggestCvTypeForJob({
      title: 'Research Fellow',
      description: 'University PhD research and teaching.',
    });
    expect(research.approach.id).toBe('academic');
    expect(research.international_model.id).toBe('academic_cv');

    expect(suggestCvTypeForJob({
      title: 'Director of Operations',
      description: 'Lead managers across regions.',
      country_code: 'DE',
    }).approach.id).toBe('executive');

    expect(suggestCvTypeForJob({
      title: 'Campus job',
      description: 'Student scholarship Erasmus internship',
      audience: 'student',
    }).international_model.id).toMatch(/student_international|europass/);
  });
});
