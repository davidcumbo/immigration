import React from 'react';
import { useLanguage } from '../lib/LanguageContext';
import { PageHeader } from '../components/ui/PageHeader';
import { StaffHome } from '../components/StaffHome';

/**
 * The employee panel (/employee in the staff console): the same home every staff member has
 * (StaffHome — shift, approval queues, performance, recent shifts), for employees who moderate
 * without being console workers.
 */
export function EmployeeDashboardPage() {
  const { t } = useLanguage();
  return (
    <div className="ui-page dash dash-canvas min-h-screen px-4 pb-8 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto">
        <PageHeader backTo="/" title={t('employeeDashboard') || 'Painel do Colaborador'} />
        <StaffHome approvalsHref="/?tab=postapprovals" />
      </div>
    </div>
  );
}
