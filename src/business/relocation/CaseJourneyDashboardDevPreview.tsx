import { CaseJourneyDashboard } from './CaseJourneyDashboard';
import { CASE_PANEL_DEV_EMPLOYEE, casePanelDevFixture } from './casePanelDevFixture';

/**
 * DEV-only mount of the case Painel mirror with the render-test fixture.
 * Reachable at `/dev/case-painel` on the Business surface (business.localhost).
 * Folded out of production by the `import.meta.env.DEV` gate in BusinessApp.
 */
export default function CaseJourneyDashboardDevPreview() {
  return (
    <div
      className="biz-root min-h-screen"
      data-testid="case-painel-dev-preview"
      data-dev-only="true"
    >
      <main className="biz-main mx-auto w-full min-w-0 max-w-7xl flex-1 px-3 py-5 sm:px-6 sm:py-7">
        <CaseJourneyDashboard
          dashboard={casePanelDevFixture()}
          employee={CASE_PANEL_DEV_EMPLOYEE}
          officeStage="assessment"
          officeStatus="open"
        />
      </main>
    </div>
  );
}
