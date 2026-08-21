import React, { useMemo, useState } from 'react';
import { AlertTriangle, Loader2, Plus } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { can } from '../../lib/communityPermissions';
import {
  INCIDENT_CATEGORIES, INCIDENT_STATUSES,
  type CommunityIncidentRow, type IncidentCategory, type IncidentStatus,
} from '../../lib/communityClient';
import {
  useCommunityIncidents,
  useCreateIncident,
  useUpdateIncident,
} from '../../hooks/queries/useCommunityManagement';
import { filterToggleClassName } from '../ui/PageFilters';
import { Skeleton } from '../ui/Skeleton';
import { CommunityModal } from './CommunityModal';
import type { CommunityTabProps } from './types';
import {
  Badge, EmptyState, Pagination, SectionCard,
  errorMessage, fieldClass, formatDateTime, primaryButtonClass,
} from './CommunityShared';

const PAGE_SIZE = 25;

function useIncidentLabels() {
  const { t } = useLanguage();
  return useMemo(() => ({
    status: {
      open: t('cmIncidentOpen'),
      under_review: t('cmIncidentUnderReview'),
      resolved: t('cmIncidentResolved'),
      escalated: t('cmIncidentEscalated'),
      dismissed: t('cmIncidentDismissed'),
    } as Record<IncidentStatus, string>,
    category: {
      conduct: t('cmCatConduct'),
      safety: t('cmCatSafety'),
      harassment: t('cmCatHarassment'),
      no_show: t('cmCatNoShow'),
      payment: t('cmCatPayment'),
      venue: t('cmCatVenue'),
      other: t('cmCatOther'),
    } as Record<IncidentCategory, string>,
    severity: {
      low: t('cmSeverityLow'),
      medium: t('cmSeverityMedium'),
      high: t('cmSeverityHigh'),
    } as Record<string, string>,
  }), [t]);
}

export function CommunityIncidentsTab({ context, scope }: CommunityTabProps) {
  const { t } = useLanguage();
  const labels = useIncidentLabels();
  const [status, setStatus] = useState<IncidentStatus | ''>('');
  const [offset, setOffset] = useState(0);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<CommunityIncidentRow | null>(null);

  const { data, isLoading, error } = useCommunityIncidents(
    scope.countryId
      ? { countryId: scope.countryId, city: scope.city, status: status || null, limit: PAGE_SIZE, offset }
      : null,
  );
  const rows = data ?? [];
  const total = rows[0]?.total_count ?? 0;

  const mayManage = can(context, 'community.incidents.manage', {
    countryId: scope.countryId,
    city: scope.city,
  });

  if (!scope.countryId) return <EmptyState message={t('cmSelectCountry')} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        {mayManage && (
          <button type="button" onClick={() => setCreating(true)} className={primaryButtonClass}>
            <Plus size={14} /> {t('cmNewIncident')}
          </button>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => { setStatus(''); setOffset(0); }}
            className={filterToggleClassName(status === '')}
          >
            {t('all')}
          </button>
          {INCIDENT_STATUSES.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => { setStatus(value); setOffset(0); }}
              className={filterToggleClassName(status === value)}
            >
              {labels.status[value]}
            </button>
          ))}
        </div>
      </div>

      <SectionCard
        title={t('cmTabIncidents')}
        icon={<AlertTriangle size={16} className="text-accent shrink-0" />}
      >
        {isLoading ? (
          <div className="p-4 space-y-3">
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}
          </div>
        ) : error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : rows.length === 0 ? (
          <EmptyState message={t('cmNoIncidents')} />
        ) : (
          <>
            <div className="divide-y divide-border">
              {rows.map((row) => (
                <button
                  key={row.incident_id}
                  type="button"
                  onClick={() => setOpen(row)}
                  className="w-full text-left p-4 space-y-1.5 hover:bg-foreground/[0.02] transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    {/* Rendered as text — never through dangerouslySetInnerHTML. */}
                    <p className="text-sm font-semibold text-foreground min-w-0 break-words">{row.title}</p>
                    <Badge tone={row.status === 'escalated' ? 'danger' : row.status === 'resolved' ? 'accent' : 'muted'}>
                      {labels.status[row.status]}
                    </Badge>
                  </div>
                  <p className="text-xs font-bold text-muted-foreground">
                    {labels.category[row.category]} · {labels.severity[row.severity]}
                    {row.city ? ` · ${row.city}` : ''} · {formatDateTime(row.created_at)}
                  </p>
                </button>
              ))}
            </div>
            <Pagination
              offset={offset}
              limit={PAGE_SIZE}
              total={total}
              onChange={setOffset}
              labels={{
                previous: t('cmPrevious'),
                next: t('cmNext'),
                range: (from, to, n) => `${from}–${to} / ${n}`,
              }}
            />
          </>
        )}
      </SectionCard>

      {creating && (
        <CreateIncidentModal context={context} scope={scope} onClose={() => setCreating(false)} />
      )}
      {open && (
        <IncidentDetailModal
          incident={open}
          context={context}
          scope={scope}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

function CreateIncidentModal({ scope, onClose }: CommunityTabProps & { onClose: () => void }) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const labels = useIncidentLabels();
  const create = useCreateIncident();
  const [category, setCategory] = useState<IncidentCategory>('conduct');
  const [severity, setSeverity] = useState<'low' | 'medium' | 'high'>('medium');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');

  const handleCreate = async () => {
    if (!scope.countryId) return;
    try {
      await create.mutateAsync({
        category,
        severity,
        title: title.trim(),
        description: description.trim(),
        countryId: scope.countryId,
        city: scope.city,
      });
      addToast(t('cmSaved'), 'success');
      onClose();
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  return (
    <CommunityModal
      title={t('cmNewIncident')}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 bg-surface-2 border border-border text-foreground rounded-sm text-xs font-semibold"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={handleCreate}
            disabled={!title.trim() || !description.trim() || create.isPending}
            className={`flex-1 py-3 ${primaryButtonClass}`}
          >
            {create.isPending ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            {t('submit')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-bold text-muted-foreground mb-1.5 block">{t('category')}</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as IncidentCategory)}
              className={fieldClass}
            >
              {INCIDENT_CATEGORIES.map((value) => (
                <option key={value} value={value}>{labels.category[value]}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-bold text-muted-foreground mb-1.5 block">{t('cmSeverity')}</label>
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as typeof severity)}
              className={fieldClass}
            >
              {(['low', 'medium', 'high'] as const).map((value) => (
                <option key={value} value={value}>{labels.severity[value]}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="text-xs font-bold text-muted-foreground mb-1.5 block">{t('title')}</label>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} className={fieldClass} />
        </div>
        <div>
          <label className="text-xs font-bold text-muted-foreground mb-1.5 block">{t('description')}</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={6}
            className={fieldClass}
          />
        </div>
      </div>
    </CommunityModal>
  );
}

function IncidentDetailModal({
  incident,
  context,
  onClose,
}: CommunityTabProps & { incident: CommunityIncidentRow; onClose: () => void }) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const labels = useIncidentLabels();
  const update = useUpdateIncident();
  const [status, setStatus] = useState<IncidentStatus>(incident.status);
  const [note, setNote] = useState('');
  const [resolution, setResolution] = useState(incident.resolution ?? '');

  // Once escalated, only a platform administrator may move a case again — this
  // mirrors the same rule enforced inside community_update_incident().
  const locked = incident.status === 'escalated' && context.role !== 'global_admin';

  const handleUpdate = async () => {
    try {
      await update.mutateAsync({
        incidentId: incident.incident_id,
        status,
        note: note.trim() || null,
        resolution: resolution.trim() || null,
      });
      addToast(t('cmSaved'), 'success');
      onClose();
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  return (
    <CommunityModal
      title={incident.title}
      onClose={onClose}
      wide
      footer={
        locked ? undefined : (
          <>
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 bg-surface-2 border border-border text-foreground rounded-sm text-xs font-semibold"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              onClick={handleUpdate}
              disabled={update.isPending}
              className={`flex-1 py-3 ${primaryButtonClass}`}
            >
              {update.isPending && <Loader2 size={14} className="animate-spin" />}
              {t('save')}
            </button>
          </>
        )
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Badge tone="muted">{labels.category[incident.category]}</Badge>
          <Badge tone={incident.severity === 'high' ? 'danger' : 'muted'}>
            {labels.severity[incident.severity]}
          </Badge>
          <Badge tone={incident.status === 'escalated' ? 'danger' : 'accent'}>
            {labels.status[incident.status]}
          </Badge>
        </div>

        <p className="text-sm font-semibold text-muted-foreground whitespace-pre-wrap break-words">
          {incident.description}
        </p>

        <p className="text-xs font-bold text-muted-foreground/70">
          {incident.reporter_name || '—'} · {formatDateTime(incident.created_at)}
          {incident.subject_name ? ` · ${incident.subject_name}` : ''}
          {incident.event_title ? ` · ${incident.event_title}` : ''}
        </p>

        {locked ? (
          <p className="text-xs font-bold text-red-500 leading-relaxed border border-red-500/20 bg-red-500/10 rounded-sm p-3">
            {t('cmEscalatedLocked')}
          </p>
        ) : (
          <div className="space-y-3 border-t border-border pt-4">
            <div>
              <label className="text-xs font-bold text-muted-foreground mb-1.5 block">{t('status')}</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as IncidentStatus)}
                className={fieldClass}
              >
                {INCIDENT_STATUSES.map((value) => (
                  <option key={value} value={value}>{labels.status[value]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-bold text-muted-foreground mb-1.5 block">{t('cmAddNote')}</label>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className={fieldClass} />
            </div>
            {(status === 'resolved' || status === 'dismissed') && (
              <div>
                <label className="text-xs font-bold text-muted-foreground mb-1.5 block">
                  {t('cmResolution')}
                </label>
                <textarea
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value)}
                  rows={3}
                  className={fieldClass}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </CommunityModal>
  );
}
