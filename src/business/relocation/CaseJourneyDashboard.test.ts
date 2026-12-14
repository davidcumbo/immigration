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
    expect(SOURCE).toContain('relocation.panel.lowBalance');
    expect(SOURCE).toContain('data-testid="case-panel-low-balance"');
    expect(SOURCE).toContain("setView('guide')");
    expect(SOURCE).toContain('relocation.panel.guideOverview');
    expect(SOURCE).toContain('ChatMarkdown');
    expect(SOURCE).toContain('case-panel-document-detail');
    expect(SOURCE).toContain('case-panel-documents-level-');
    expect(SOURCE).toContain('biz-journey-icon--accent');
    expect(SOURCE).toContain('relocation.panel.progressOf');
    expect(SOURCE).toContain('nextDocumentTitle');
    expect(SOURCE).toContain('case-panel-entry-pending');
    expect(SOURCE).toContain('case-panel-prep');
    expect(SOURCE).toContain('interview_prep_content');
    expect(SOURCE).toContain('case-panel-has-plans');
    expect(SOURCE).toContain('case-panel-exploring');
    expect(SOURCE).toContain('case-panel-task-overdue');
    expect(SOURCE).toContain('case-panel-planning-paper');
    expect(SOURCE).toContain('biz-journey-report');
    expect(SOURCE).toContain('casePanelMoneyTotals');
    expect(SOURCE).toContain('application: Shield');
    expect(SOURCE).toContain('reviewDescription');
    expect(SOURCE).toContain('guidePrep');
    expect(SOURCE).toContain('biz-journey-meter');
    expect(SOURCE).toContain('data-testid="case-journey-dashboard"');
  });

  it('opens every copied Painel tool from shared_dashboard', () => {
    expect(SOURCE).toContain('relocation.panel.tool.${tool}');
    expect(SOURCE).toContain('relocation.panel.tool.${view}');
    for (const tool of CASE_PANEL_TOOLS) {
      expect(SOURCE).toMatch(new RegExp(`tool === '${tool}'`));
    }
    expect(SOURCE).not.toMatch(/tool === 'programs'/);
  });

  it('mirrors member tool hubs with nested screens (financial / logistics / relocation / docs / prep guide / extra)', () => {
    expect(SOURCE).toContain("onOpenScreen('income')");
    expect(SOURCE).toContain("onOpenScreen('expenses')");
    expect(SOURCE).toContain("onOpenScreen('packing')");
    expect(SOURCE).toContain("onOpenScreen('arrival')");
    expect(SOURCE).toContain("onOpenScreen('contacts')");
    expect(SOURCE).toContain("onOpenScreen('tasks-pending')");
    expect(SOURCE).toContain("onOpenScreen('origin')");
    expect(SOURCE).toContain("onOpenScreen('destination')");
    expect(SOURCE).toContain("onOpenScreen('generate')");
    expect(SOURCE).toContain("onOpenScreen('courses')");
    expect(SOURCE).toContain("onOpenScreen('notes')");
    expect(SOURCE).toContain("onOpenScreen('activity')");
    expect(SOURCE).toContain("onOpenScreen('budget')");
    expect(SOURCE).toContain("onOpenTool('relocation')");
    expect(SOURCE).toContain('category === \'income\'');
    expect(SOURCE).toContain('docs.needs_correction');
    expect(SOURCE).toContain('biz-journey-paper');
    expect(SOURCE).toContain('biz-journey-chips');
    expect(SOURCE).toContain('relocation.panel.financialSummary');
    expect(SOURCE).toContain('relocation.panel.yourLists');
    expect(SOURCE).toContain('ValueRow');
    expect(SOURCE).toContain('ChecklistRow');
  });

  it('does not copy member chat or Programs onto the case', () => {
    expect(SOURCE).not.toContain("onOpenScreen('chat')");
    expect(SOURCE).not.toContain("onOpenScreen('dv_lottery')");
    expect(SOURCE).not.toContain("onOpenScreen('express_entry')");
    expect(SOURCE).not.toContain("onOpenScreen('other_programs')");
    expect(SOURCE).not.toContain('case-panel-programs');
    expect(SOURCE).not.toContain('case-panel-prep-chat');
    const extraBlock = SOURCE.slice(SOURCE.indexOf("tool === 'extra'"));
    expect(extraBlock).toContain("onOpenScreen('courses')");
    expect(extraBlock).toContain('dashboard.courses');
  });

  it('keeps Business isolation — no social JourneyMeter / MyJourneyPage imports', () => {
    expect(SOURCE).not.toMatch(/from ['"].*MyJourneyPage/);
    expect(SOURCE).not.toMatch(/from ['"].*JourneyMeter/);
    expect(SOURCE).not.toMatch(/from ['"].*components\/journey/);
    expect(SOURCE).not.toMatch(/index\.css|listRows\.css|surface\.css/);
    // Shared Panfilo markdown (also used by Business Panfilo) is allowed.
    expect(SOURCE).toMatch(/from ['"].*panfiloChat\/ChatMarkdown/);
  });

  it('styles the mirror with Business tokens (biz-journey-*)', () => {
    expect(CSS).toContain('.biz-journey-card');
    expect(CSS).toContain('.biz-journey-row');
    expect(CSS).toContain('.biz-journey-meter');
    expect(CSS).toContain('.biz-journey-badge');
    expect(CSS).toContain('.biz-journey-chips');
    expect(CSS).toContain('.biz-journey-paper');
    expect(CSS).toContain('.biz-journey-paper-body');
    expect(CSS).toContain('.biz-journey-reloc-grid');
    expect(CSS).toContain('.biz-journey-reloc-card');
  });

  it('shows the Painel only after link_status=linked; invite/pending otherwise', () => {
    expect(CASE).toContain('!linked ? (');
    expect(CASE).toContain('<CaseJourneyDashboard');
    expect(CASE).toContain('employee={row.employee}');
    expect(CASE).toContain('data-link-status={row.link_status}');
    expect(CASE).toContain('layout="embedded"');
  });

  it('embedded layout drops repeated title, name/route row and office stage chrome', () => {
    expect(SOURCE).toContain("layout === 'embedded'");
    expect(SOURCE).toContain('data-layout={layout}');
    expect(SOURCE).toContain('{!embedded ? (');
    expect(SOURCE).toContain('biz-journey-name');
    expect(SOURCE).toContain('!embedded && officeStage');
    expect(SOURCE).toContain('!embedded && officeStatus');
    // Identity/route stay on the case header — not a second row above readiness.
    expect(SOURCE).toMatch(/\/\* Standalone keeps identity; embedded already has name\/route/);
  });
});
