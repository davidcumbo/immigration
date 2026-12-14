import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const CASE = fs.readFileSync(path.join(process.cwd(), 'src/business/relocation/RelocationCase.tsx'), 'utf8');

describe('RelocationCase — org dossier first, live mirror under it', () => {
  it('renders CaseJourneyDashboard only when linked, embedded under the dossier', () => {
    expect(CASE).toContain('linked && dashboard');
    expect(CASE).toContain('<CaseJourneyDashboard');
    expect(CASE).toContain('layout="embedded"');
    expect(CASE).toContain('employee={row.employee}');
    expect(CASE).toContain('testId="case-journey-mirror"');
  });

  it('keeps invite/pending card when not linked (no fake Painel)', () => {
    expect(CASE).toContain('<RelocationEmployeeLinkCard');
    expect(CASE).toMatch(/!linked \? \([\s\S]*RelocationEmployeeLinkCard/);
  });

  it('keeps the organization dossier always open with shared-access under it', () => {
    expect(CASE).toContain('testId="case-office-file"');
    expect(CASE).toContain('data-testid="case-office-body"');
    expect(CASE).toContain('OrganizationDossier');
    expect(CASE).not.toContain('biz-journey-office');
    expect(CASE).not.toMatch(/<details[\s\S]*OrganizationDossier/);
    // Unlink / shared access belongs with the org file, before the live mirror.
    expect(CASE).toMatch(/OrganizationDossier[\s\S]*compact[\s\S]*case-journey-mirror/);
  });

  it('uses a single case eyebrow — Painel title only on the mirror section', () => {
    expect(CASE).toContain("eyebrow={t('conexoes.caseEyebrow')}");
    expect(CASE).toMatch(/PageHeader[\s\S]*eyebrow=\{t\('conexoes\.caseEyebrow'\)\}/);
    expect(CASE).not.toMatch(/PageHeader[\s\S]*eyebrow=\{t\('relocation\.journeyMirrorTitle'\)\}/);
  });
});
