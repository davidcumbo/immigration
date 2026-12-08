/**
 * Isolated DEV preview of the case Painel mirror (no Business auth).
 * Served by `node scripts/case-painel-preview.mjs`.
 */
import { createRoot } from 'react-dom/client';
import { createElement, StrictMode, useState } from 'react';
import '../business.css';
import { setActiveBusinessLanguage } from '../i18n/runtime';
import en from '../i18n/en';
import { CaseJourneyDashboard } from './CaseJourneyDashboard';
import { CASE_PANEL_DEV_EMPLOYEE, casePanelDevFixture } from './casePanelDevFixture';

setActiveBusinessLanguage('en', en);

function Preview() {
  const [key] = useState(0);
  return (
    <div style={{ maxWidth: 720, margin: '0 auto', padding: 16 }} data-testid="case-painel-preview">
      <p style={{ color: '#818384', fontSize: 13, marginBottom: 12 }}>
        Case Painel preview — linked shared_dashboard fixture (no chat / Programs)
      </p>
      <CaseJourneyDashboard
        key={key}
        dashboard={casePanelDevFixture()}
        employee={CASE_PANEL_DEV_EMPLOYEE as never}
        officeStage="visa"
        officeStatus="open"
      />
    </div>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(createElement(StrictMode, null, createElement(Preview)));
}
