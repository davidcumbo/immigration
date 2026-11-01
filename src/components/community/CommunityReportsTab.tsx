import React, { useMemo, useState } from 'react';
import { FileText } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { can } from '../../lib/communityPermissions';
import { REPORT_TYPES, type CommunityReportRow, type ReportType } from '../../lib/communityClient';
import { useCommunityReports, useCreateReport } from '../../hooks/queries/useCommunityManagement';
import { UiEmptyState, UiField } from '../ui/Surface';
import { CommunityModal } from './CommunityModal';
import type { CommunityTabProps } from './types';
import {
  Badge, EmptyState, FactRows, ListRow, RowsSkeleton, SectionCard,
  errorMessage, formatDate, primaryButtonClass, secondaryButtonClass,
} from './CommunityShared';

function useReportLabels() {
  const { t } = useLanguage();
  return useMemo(() => ({
    monthly_country: t('cmReportMonthly'),
    city_activity: t('cmReportCity'),
    event_followup: t('cmReportEvent'),
    community_growth: t('cmReportGrowth'),
  } as Record<ReportType, string>), [t]);
}

export function CommunityReportsTab({ context, scope }: CommunityTabProps) {
  const { t } = useLanguage();
  const labels = useReportLabels();
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<CommunityReportRow | null>(null);

  const { data, isLoading, error } = useCommunityReports(
    scope.countryId ? { countryId: scope.countryId, city: scope.city } : null,
  );
  const rows = data ?? [];

  const mayCreate = can(context, 'community.reports.create', {
    countryId: scope.countryId,
    city: scope.city,
  });

  if (!scope.countryId) return <UiEmptyState icon={<FileText size={26} />} title={t('cmSelectCountry')} />;

  return (
    <div className="ui-list-page">
      {mayCreate && (
        <section className="ui-card">
          <ListRow title={t('cmNewReport')} onClick={() => setCreating(true)} />
        </section>
      )}

      <SectionCard title={t('cmTabReports')}>
        {isLoading ? (
          <RowsSkeleton rows={3} />
        ) : error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : rows.length === 0 ? (
          <EmptyState message={t('cmNoReports')} />
        ) : (
          rows.map((row) => (
            <ListRow
              key={row.report_id}
              title={row.title}
              hints={[
                `${labels[row.report_type]}${row.city ? ` · ${row.city}` : ''}`,
                `${row.author_name || '—'} · ${formatDate(row.created_at)}`,
              ]}
              badges={
                <Badge tone={row.status === 'submitted' ? 'accent' : 'muted'}>
                  {row.status === 'submitted' ? t('cmSubmitted') : t('cmDraft')}
                </Badge>
              }
              onClick={() => setOpen(row)}
            />
          ))
        )}
      </SectionCard>

      {creating && (
        <CreateReportModal context={context} scope={scope} onClose={() => setCreating(false)} />
      )}
      {open && <ReportDetailModal report={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function CreateReportModal({ scope, onClose }: CommunityTabProps & { onClose: () => void }) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const labels = useReportLabels();
  const create = useCreateReport();

  const [reportType, setReportType] = useState<ReportType>('monthly_country');
  const [title, setTitle] = useState('');
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [fields, setFields] = useState({
    problems: '', needs: '', feedback: '', challenges: '', recommendations: '', priorities: '',
  });

  const set = (key: keyof typeof fields) => (event: React.ChangeEvent<HTMLTextAreaElement>) =>
    setFields((prev) => ({ ...prev, [key]: event.target.value }));

  const handleSave = async (submit: boolean) => {
    if (!scope.countryId) return;
    try {
      await create.mutateAsync({
        reportType,
        title: title.trim(),
        countryId: scope.countryId,
        city: scope.city,
        periodStart: periodStart || null,
        periodEnd: periodEnd || null,
        ...fields,
        submit,
      });
      addToast(t('cmSaved'), 'success');
      onClose();
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  return (
    <CommunityModal
      title={t('cmNewReport')}
      onClose={onClose}
      wide
      footer={
        <>
          <button
            type="button"
            onClick={() => handleSave(false)}
            disabled={!title.trim() || create.isPending}
            className={secondaryButtonClass}
          >
            {t('cmSaveDraft')}
          </button>
          <button
            type="button"
            onClick={() => handleSave(true)}
            disabled={!title.trim() || create.isPending}
            className={primaryButtonClass}
          >
            {t('cmSubmitReport')}
          </button>
        </>
      }
    >
      <div className="ui-list-page !pt-0">
        <section className="ui-card">
          <UiField label={t('cmReportType')}>
            <select value={reportType} onChange={(e) => setReportType(e.target.value as ReportType)}>
              {REPORT_TYPES.map((value) => (
                <option key={value} value={value}>{labels[value]}</option>
              ))}
            </select>
          </UiField>
          <UiField label={t('title')}>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
          </UiField>
          <UiField label={`${t('cmPeriod')} (${t('cmOptional')})`}>
            <input type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
          </UiField>
          <UiField label={`${t('cmPeriod')} → (${t('cmOptional')})`}>
            <input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
          </UiField>
          {/* Numbers are snapshotted server-side from live data; leaders only write the qualitative sections. */}
          <p className="ui-row-desc px-4 pb-3">{t('cmAutoStats')}</p>
        </section>

        <section className="ui-card">
          {([
            ['problems', t('cmProblems')],
            ['needs', t('cmNeeds')],
            ['feedback', t('cmFeedback')],
            ['challenges', t('cmChallenges')],
            ['recommendations', t('cmRecommendations')],
            ['priorities', t('cmPriorities')],
          ] as const).map(([key, label]) => (
            <UiField key={key} label={label}>
              <textarea value={fields[key]} onChange={set(key)} rows={3} />
            </UiField>
          ))}
        </section>
      </div>
    </CommunityModal>
  );
}

function ReportDetailModal({
  report,
  onClose,
}: {
  report: CommunityReportRow;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const stats = report.stats;

  const sections: [string, string | null][] = [
    [t('cmProblems'), report.problems],
    [t('cmNeeds'), report.needs],
    [t('cmFeedback'), report.feedback],
    [t('cmChallenges'), report.challenges],
    [t('cmRecommendations'), report.recommendations],
    [t('cmPriorities'), report.priorities],
  ];

  return (
    <CommunityModal title={report.title} onClose={onClose} wide>
      <div className="ui-list-page !pt-0">
        {stats && (
          <section className="ui-card">
            <FactRows
              rows={[
                { label: t('cmTotalMembers'), value: stats.total_members },
                { label: t('cmUpcomingEvents'), value: stats.upcoming_events },
                { label: t('cmConfirmedParticipants'), value: stats.confirmed_participants },
                { label: t('cmQrAttendances'), value: stats.qr_attendances },
              ]}
            />
          </section>
        )}

        {sections.filter(([, value]) => value).map(([label, value]) => (
          <section key={label}>
            <h2 className="ui-list-heading">{label}</h2>
            <div className="ui-card ui-card--padded">
              <p className="ui-row-title whitespace-pre-wrap break-words">{value}</p>
            </div>
          </section>
        ))}
      </div>
    </CommunityModal>
  );
}
