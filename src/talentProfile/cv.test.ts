// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CvDocument } from './CvDocument';
import type { CvLabels } from './labels';
import { emptyProfile, profileStrength, safeImageSrc, TEMPLATE_IDS, type TalentProfile } from './model';

const LABELS: CvLabels = {
  profile: 'Profile', contact: 'Contact', experience: 'Experience', education: 'Education', certificates: 'Certificates',
  skills: 'Skills', languages: 'Languages', characteristics: 'Characteristics', interests: 'Interests', references: 'References',
  referencesOnRequest: 'References available on request', mobility: 'International mobility', additional: 'Additional information',
  present: 'Present', expires: 'expires', credential: 'Credential', targetCountries: 'Wants to work in',
  workAuthorization: 'Authorized to work in', openToRelocation: 'Open to relocation', notOpenToRelocation: 'Not looking to relocate',
  needsVisa: 'Needs visa sponsorship', noVisaNeeded: 'No visa sponsorship needed',
  remote: { onsite: 'On-site', hybrid: 'Hybrid', remote: 'Remote', any: 'Any' }, availableFrom: 'Available from',
  drivingLicense: 'Driving licence', skillLevels: { 1: 'Beginner', 2: 'Basic', 3: 'Intermediate', 4: 'Advanced', 5: 'Expert' },
  languageLevels: { A1: 'A1', A2: 'A2', B1: 'B1', B2: 'B2', C1: 'C1', C2: 'C2', NATIVE: 'Native' }, photoAlt: 'Photo',
};

const render = (profile: TalentProfile) => renderToStaticMarkup(createElement(CvDocument, { profile, labels: LABELS, locale: 'en-GB' }));

const FULL: TalentProfile = {
  ...emptyProfile(), hidden_sections: [],
  full_name: 'Fatima Diallo', headline: 'Portuguese teacher', summary: 'Five years teaching.',
  phone: '+351 912 345 678', professional_email: 'fatima@example.org', city: 'Lisboa', country_code: 'PT',
  linkedin_url: 'https://www.linkedin.com/in/fatima',
  experiences: [{ job_title: 'Teacher', company: 'Escola', start_year: 2019, start_month: 9, is_current: true, description: 'Taught.' }],
  education: [{ qualification: 'BA Languages', institution: 'UCAD', end_year: 2017 }],
  certificates: [{ name: 'CELTA', issuer: 'Cambridge', issue_year: 2020 }],
  skills: [{ name: 'Teaching', level: 5 }], languages: [{ language: 'Wolof', level: 'NATIVE' }],
  characteristics: [{ label: 'Teamwork' }], interests: [{ label: 'Travel' }],
  references: [{ name: 'Dr. Ndiaye', position: 'Director' }],
  target_country_codes: ['PT', 'ES'], open_to_relocation: true,
};

describe('CV templates', () => {
  it.each(TEMPLATE_IDS)('%s renders the same content', (template) => {
    const html = render({ ...FULL, template_id: template });
    for (const text of ['Fatima Diallo', 'Portuguese teacher', 'Teacher', 'BA Languages', 'CELTA', 'Teaching', 'Wolof', 'Teamwork', 'Travel', 'Dr. Ndiaye', 'Present']) {
      expect(html, `${template}: ${text}`).toContain(text);
    }
    expect(html).toContain(`data-template="${template}"`);
  });

  it.each(TEMPLATE_IDS)('%s shows no empty section, title or placeholder', (template) => {
    const html = render({ ...emptyProfile(), template_id: template, full_name: 'Only A Name' });
    expect(html).toContain('Only A Name');
    for (const title of ['Experience', 'Education', 'Certificates', 'Skills', 'Languages', 'Interests', 'References', 'Contact', 'Profile', 'International mobility']) {
      expect(html, `${template}: ${title}`).not.toContain(`>${title}<`);
    }
  });

  it('hides the sections the member switched off', () => {
    const html = render({ ...FULL, hidden_sections: ['experience', 'interests'] });
    expect(html).not.toContain('>Experience<');
    expect(html).not.toContain('Travel');
    expect(html).toContain('>Education<');
  });

  it('ignores entries without their meaningful field', () => {
    const html = render({ ...emptyProfile(), experiences: [{ description: 'orphan text' }], skills: [{ name: '  ' }] });
    expect(html).not.toContain('orphan text');
    expect(html).not.toContain('>Skills<');
  });

  it('says "references on request" only when chosen and no reference is listed', () => {
    expect(render({ ...emptyProfile(), references_on_request: true })).toContain('References available on request');
    expect(render({ ...emptyProfile(), references_on_request: false })).not.toContain('References');
  });

  it('renders user text as text and never emits unsafe links or images', () => {
    const html = render({
      ...FULL,
      full_name: '<img src=x onerror=alert(1)>',
      summary: '<script>alert(1)</script>',
      linkedin_url: 'javascript:alert(1)',
      portfolio_url: 'http://insecure.example.org',
      certificates: [{ name: 'X', credential_url: 'data:text/html,<script>alert(1)</script>' }],
      photo_source: 'upload',
      photo: 'javascript:alert(1)',
    });
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toMatch(/href="(javascript|data|http):/);
    expect(html).not.toMatch(/<img[^>]+src="javascript/);
  });

  it('includes the HIMMIH or uploaded photo, loaded eagerly so the printed copy has it too', () => {
    const html = render({ ...FULL, photo_source: 'himmih', photo: '/media/avatars/u/a.webp', photo_shape: 'rounded' });
    expect(html).toMatch(/<img[^>]+src="\/media\/avatars\/u\/a\.webp"/);
    expect(html).toContain('tp-photo--rounded');
    expect(html).not.toContain('loading="lazy"');
    expect(render({ ...FULL, photo_source: 'none', photo: '/media/avatars/u/a.webp' })).not.toContain('<img');
  });

  it('opens safe links in a new tab without referrer', () => {
    const html = render(FULL);
    expect(html).toContain('href="https://www.linkedin.com/in/fatima"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });
});

describe('profile helpers', () => {
  it('only accepts https or HIMMIH media images', () => {
    expect(safeImageSrc('/media/talent-photos/u/p.jpg')).toBe('/media/talent-photos/u/p.jpg');
    expect(safeImageSrc('https://cdn.example.org/a.jpg')).toBe('https://cdn.example.org/a.jpg');
    for (const bad of ['javascript:alert(1)', 'http://x.org/a.jpg', '/media/../private/x', 'https://u:p@x.org/a.jpg', '/etc/passwd', '']) {
      expect(safeImageSrc(bad), bad).toBeUndefined();
    }
  });

  it('scores strength from useful sections only', () => {
    expect(profileStrength(emptyProfile())).toBe(0);
    expect(profileStrength({ ...emptyProfile(), interests: [{ label: 'Travel' }], driving_license: 'B' })).toBe(0);
    expect(profileStrength({ ...FULL, photo_source: 'himmih' })).toBe(100);
  });
});
