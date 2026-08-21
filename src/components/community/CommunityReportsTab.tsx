import React, { useMemo, useState } from 'react';
import { FileText, Loader2, Plus } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { can } from '../../lib/communityPermissions';
import { REPORT_TYPES, type CommunityReportRow, type ReportType } from '../../lib/communityClient';
import { useCommunityReports, useCreateReport } from '../../hooks/queries/useCommunityManagement';
import { Skeleton } from '../ui/Skeleton';
import { CommunityModal } from './CommunityModal';
import type { CommunityTabProps } from './types';
import {
  Badge, EmptyState, SectionCard, errorMessage, fieldClass, formatDate, primaryButtonClass,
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

  if (!scope.countryId) return <EmptyState message={t('cmSelectCountry')} />;

  return (
    <div className="space-y-6">
      {mayCreate && (
        <button type="button" onClick={() => setCreating(true)} className={primaryButtonClass}>
          <Plus size={14} /> {t('cmNewReport')}
        </button>
      )}

      <SectionCard title={t('cmTabReports')} icon={<FileText size={16} className="text-accent shrink-0" />}>
        {isLoading ? (
          <div className="p-4 space-y-3">
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : rows.length === 0 ? (
          <EmptyState message={t('cmNoReports')} />
        ) : (
          <div className="divide-y divide-border">
            {rows.map((row) => (
              <button
                key={row.report_id}
                type="button"
                onClick={() => setOpen(row)}
                className="w-full text-left p-4 space-y-1.5 hover:bg-foreground/[0.02] transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-semibold text-foreground min-w-0 break-words">{row.title}</p>
                  <Badge tone={row.status === 'submitted' ? 'accent' : 'muted'}>
                    {row.status === 'submitted' ? t('cmSubmitted') : t('cmDraft')}
                  </Badge>
                </div>
                <p className="text-xs font-bold text-muted-foreground">
                  {labels[row.report_type]}
                  {row.city ? ` · ${row.city}` : ''} · {row.author_name || '—'} · {formatDate(row.created_at)}
                </p>
              </button>
            ))}
          </div>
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
            className="flex-1 py-3 bg-surface-2 border border-border text-foreground rounded-sm text-xs font-semibold disabled:opacity-40"
          >
            {t('cmSaveDraft')}
          </button>
          <button
            type="button"
            onClick={() => handleSave(true)}
            disabled={!title.trim() || create.isPending}
            className={`flex-1 py-3 ${primaryButtonClass}`}
          >
            {create.isPending && <Loader2 size={14} className="animate-spin" />}
            {t('cmSubmitReport')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Numbers are snapshotted server-side from live data; leaders only write
            the qualitative sections. */}
        <p className="text-xs font-bold text-muted-foreground leading-relaxed border border-border rounded-sm p-3">
          {t('cmAutoStats')}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-bold text-muted-foreground mb-1.5 block">{t('cmReportType')}</label>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value as ReportType)}
              className={fieldClass}
            >
              {REPORT_TYPES.map((value) => (
                <option key={value} value={value}>{labels[value]}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-bold text-muted-foreground mb-1.5 block">{t('title')}</label>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} className={fieldClass} />
          </div>
          <div>
            <label className="text-xs font-bold text-muted-foreground mb-1.5 block">
              {t('cmPeriod')} ({t('cmOptional')})
            </label>
            <input
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              className={fieldClass}
            />
          </div>
          <div>
            <label className="text-xs font-bold text-muted-foreground mb-1.5 block">&nbsp;</label>
            <input
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              className={fieldClass}
            />
          </div>
        </div>

        {([
          ['problems', t('cmProblems')],
          ['needs', t('cmNeeds')],
          ['feedback', t('cmFeedback')],
          ['challenges', t('cmChallenges')],
          ['recommendations', t('cmRecommendations')],
          ['priorities', t('cmPriorities')],
        ] as const).map(([key, label]) => (
          <div key={key}>
            <label className="text-xs font-bold text-muted-foreground mb-1.5 block">{label}</label>
            <textarea value={fields[key]} onChange={set(key)} rows={3} className={fieldClass} />
          </div>
        ))}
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
      <div className="space-y-5">
        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Stat label={t('cmTotalMembers')} value={stats.total_members} />
            <Stat label={t('cmUpcomingEvents')} value={stats.upcoming_events} />
            <Stat label={t('cmConfirmedParticipants')} value={stats.confirmed_participants} />
            <Stat label={t('cmQrAttendances')} value={stats.qr_attendances} />
          </div>
        )}

        {sections.filter(([, value]) => value).map(([label, value]) => (
          <div key={label}>
            <h4 className="text-sm font-semibold text-foreground mb-1.5">{label}</h4>
            <p className="text-sm font-semibold text-muted-foreground whitespace-pre-wrap break-words">
              {value}
            </p>
          </div>
        ))}
      </div>
    </CommunityModal>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="border border-border rounded-sm p-3">
      <p className="text-xs font-bold text-muted-foreground mb-1">{label}</p>
      <p className="text-base font-semibold text-foreground">{value}</p>
    </div>
  );
}
