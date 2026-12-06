import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CASE_PANEL_PROFILE_FIELDS, CASE_PANEL_PROFILE_LABEL } from './casePanelDossier';

const TYPES = fs.readFileSync(path.join(process.cwd(), 'src/business/relocation/types.ts'), 'utf8');
const DASH = fs.readFileSync(path.join(process.cwd(), 'src/business/relocation/CaseJourneyDashboard.tsx'), 'utf8');
const PT = fs.readFileSync(path.join(process.cwd(), 'src/business/i18n/pt.ts'), 'utf8');

describe('casePanelDossier — full SharedDashboardProfile coverage', () => {
  it('lists every SharedDashboardProfile field', () => {
    const block = TYPES.slice(
      TYPES.indexOf('export interface SharedDashboardProfile'),
      TYPES.indexOf('export interface SharedDashboardTask'),
    );
    const typeFields = [...block.matchAll(/^\s{2}(\w+):/gm)].map((m) => m[1]);
    expect([...CASE_PANEL_PROFILE_FIELDS].sort()).toEqual([...typeFields].sort());
  });

  it('maps every field to a business i18n label that exists in pt', () => {
    for (const field of CASE_PANEL_PROFILE_FIELDS) {
      const key = CASE_PANEL_PROFILE_LABEL[field];
      expect(PT, key).toContain(`'${key}':`);
    }
  });

  it('renders every profile field in the planning tool', () => {
    expect(DASH).toContain('CASE_PANEL_PROFILE_FIELDS');
    expect(DASH).toContain('data-profile-field={item.field}');
    expect(DASH).toContain('data-testid="case-panel-planning"');
  });
});
