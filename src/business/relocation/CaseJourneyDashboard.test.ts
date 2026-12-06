import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CASE_PANEL_TOOLS } from './casePanelModel';

const SOURCE = fs.readFileSync(path.join(process.cwd(), 'src/business/relocation/CaseJourneyDashboard.tsx'), 'utf8');
const CASE = fs.readFileSync(path.join(process.cwd(), 'src/business/relocation/RelocationCase.tsx'), 'utf8');
const CSS = fs.readFileSync(path.join(process.cwd(), 'src/business/business.css'), 'utf8');

describe('CaseJourneyDashboard — Painel de Viagem parity in the case profile', () => {
  it('draws the Painel home blocks: profile, readiness, guide, process, tools', () => {
    expect(SOURCE).toContain('relocation.panel.readiness');
    expect(SOURCE).toContain('relocation.panel.viewGuide');
    expect(SOURCE).toContain('relocation.panel.organiseIdea');
    expect(SOURCE).toContain('relocation.panel.processHeading');
    expect(SOURCE).toContain('relocation.panel.tools');
    expect(SOURCE).toContain('relocation.panel.stepOf');
    expect(SOURCE).toContain('relocation.panel.status');
    expect(SOURCE).toContain('biz-journey-meter');
    expect(SOURCE).toContain('data-testid="case-journey-dashboard"');
  });

  it('opens every Painel tool from shared_dashboard', () => {
    expect(SOURCE).toContain('relocation.panel.tool.${tool}');
    expect(SOURCE).toContain('relocation.panel.tool.${view}');
    for (const tool of CASE_PANEL_TOOLS) {
      expect(SOURCE).toMatch(new RegExp(`tool === '${tool}'`));
    }
  });

  it('mirrors member tool hubs with nested screens (financial / logistics / relocation)', () => {
    expect(SOURCE).toContain("onOpenScreen('planned')");
    expect(SOURCE).toContain("onOpenScreen('expenses')");
    expect(SOURCE).toContain("onOpenScreen('packing')");
    expect(SOURCE).toContain("onOpenScreen('arrival')");
    expect(SOURCE).toContain("onOpenScreen('contacts')");
    expect(SOURCE).toContain("onOpenScreen('tasks-pending')");
    expect(SOURCE).toContain('relocation.panel.financialSummary');
    expect(SOURCE).toContain('relocation.panel.yourLists');
    expect(SOURCE).toContain('ValueRow');
    expect(SOURCE).toContain('ChecklistRow');
  });

  it('keeps Business isolation — no social JourneyMeter / MyJourneyPage imports', () => {
    expect(SOURCE).not.toMatch(/from ['"].*MyJourneyPage/);
    expect(SOURCE).not.toMatch(/from ['"].*JourneyMeter/);
    expect(SOURCE).not.toMatch(/from ['"].*components\/journey/);
    expect(SOURCE).not.toMatch(/index\.css|listRows\.css|surface\.css/);
  });

  it('styles the mirror with Business tokens (biz-journey-*)', () => {
    expect(CSS).toContain('.biz-journey-card');
    expect(CSS).toContain('.biz-journey-row');
    expect(CSS).toContain('.biz-journey-meter');
    expect(CSS).toContain('.biz-journey-badge');
  });

  it('shows the Painel only after link_status=linked; invite/pending otherwise', () => {
    expect(CASE).toContain('!linked ? (');
    expect(CASE).toContain('<CaseJourneyDashboard');
    expect(CASE).toContain('employee={row.employee}');
    expect(CASE).toContain('data-link-status={row.link_status}');
  });
});
