import { describe, expect, it } from 'vitest';
import { communityGroupDisplayName } from './communityGroupLabel';
import { decisiveEmigrantsGroupLabel } from './decisiveEmigrantsGroupLabel';

const t = (key: string) =>
  ({
    decisiveEmigrantsGroupName: 'Ba emigrés décisifs {country}',
    communityNationalityInHost: '{nationality} na {host}',
  }[key] ?? key);

describe('communityGroupDisplayName', () => {
  it('localizes Emigrantes Décisivos groups for Lingala (French country names)', () => {
    expect(
      communityGroupDisplayName(
        { name: 'Emigrantes Décisivos França', category: 'emigrantes_decisivos' },
        'ln',
        t,
      ),
    ).toMatch(/Ba emigrés décisifs/i);
    expect(
      decisiveEmigrantsGroupLabel('Emigrantes Décisivos Portugal', 'emigrantes_decisivos', 'ln', t),
    ).toContain('Portugal');
  });

  it('builds nationality + host from ISO codes in the official language of the UI locale', () => {
    const label = communityGroupDisplayName(
      {
        name: 'Angolanos em Portugal',
        country_code: 'ao',
        host_country_code: 'PT',
      },
      'ln',
      t,
    );
    expect(label).toContain('na');
    expect(label.toLowerCase()).toMatch(/angola|angolais/);
    expect(label.toLowerCase()).toMatch(/portugal/);
  });
});
