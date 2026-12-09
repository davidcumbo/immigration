import { describe, expect, it } from 'vitest';
import { OFFERED_STYLES } from './styles';
import { listCvTypesForModel, suggestCvTypeForJob } from './cvTypesForAi';

describe('cvTypesForAi', () => {
  it('exposes every offered visual style and the five content approaches', () => {
    const catalogue = listCvTypesForModel();
    expect(catalogue.approaches).toHaveLength(5);
    expect(catalogue.styles.map((row) => row.id).sort()).toEqual(
      OFFERED_STYLES.map((row) => row.id).slice().sort(),
    );
  });

  it('suggests a European style for a Portugal job and Canadian for Canada', () => {
    const pt = suggestCvTypeForJob({
      title: 'Enfermeira',
      country_code: 'PT',
      description: 'Cuidados hospitalares e triagem.',
      skills: ['triagem'],
    });
    expect(pt.recommended.template_id).toMatch(/eu_|classic_sidebar|af_/);
    expect(['chronological', 'combination', 'functional']).toContain(pt.approach.id);

    const ca = suggestCvTypeForJob({
      title: 'Software Engineer',
      country_code: 'CA',
      description: 'Backend services.',
    });
    expect(ca.recommended.template_id).toBe('ca_classic');

    const us = suggestCvTypeForJob({
      title: 'Product Designer',
      country_code: 'US',
      description: 'UX and creative product work.',
    });
    expect(us.recommended.template_id).toBe('us_modern');
  });

  it('suggests an academic approach for research roles and executive for directors', () => {
    expect(suggestCvTypeForJob({
      title: 'Research Fellow',
      description: 'University PhD research and teaching.',
    }).approach.id).toBe('academic');

    expect(suggestCvTypeForJob({
      title: 'Director of Operations',
      description: 'Lead managers across regions.',
    }).approach.id).toBe('executive');
  });
});
