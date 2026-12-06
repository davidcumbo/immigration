import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const CASE = fs.readFileSync(path.join(process.cwd(), 'src/business/relocation/RelocationCase.tsx'), 'utf8');

describe('RelocationCase — Painel is the linked case profile', () => {
  it('renders CaseJourneyDashboard only when linked', () => {
    expect(CASE).toContain('!linked ? (');
    expect(CASE).toContain('<CaseJourneyDashboard');
    expect(CASE).toContain('employee={row.employee}');
  });

  it('keeps invite/pending card when not linked (no fake Painel)', () => {
    expect(CASE).toContain('<RelocationEmployeeLinkCard');
    expect(CASE).toMatch(/!linked \? \([\s\S]*RelocationEmployeeLinkCard/);
  });

  it('folds the office file under details when linked so the Painel stays the profile', () => {
    expect(CASE).toContain('data-testid="case-office-file"');
    expect(CASE).toContain('biz-journey-office');
    expect(CASE).toContain('data-testid="case-office-body"');
    expect(CASE).toMatch(/linked \? \([\s\S]*<details className="biz-journey-office">/);
  });
});
