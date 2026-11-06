import React, { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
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
import { UiEmptyState, UiField } from '../ui/Surface';
import { CommunityModal } from './CommunityModal';
import type { CommunityTabProps } from './types';
import {
  Badge, EmptyState, FactRows, ListRow, Pagination, RowsSkeleton, SectionCard,
  errorMessage, formatDateTime, primaryButtonClass, secondaryButtonClass,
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

  if (!scope.countryId) return <UiEmptyState icon={<AlertTriangle size={26} />} title={t('cmSelectCountry')} />;

  return (
    <div className="ui-list-page">
      {mayManage && (
        <section className="ui-card">
          <ListRow title={t('cmNewIncident')} onClick={() => setCreating(true)} />
        </section>
      )}

      <SectionCard
        title={t('cmTabIncidents')}
        toolbar={
          <div className="ui-chips">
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
        }
      >
        {isLoading ? (
          <RowsSkeleton rows={3} />
        ) : error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : rows.length === 0 ? (
          <EmptyState message={t('cmNoIncidents')} />
        ) : (
          <>
            {rows.map((row) => (
              <ListRow
                key={row.incident_id}
                // Rendered as text — never through dangerouslySetInnerHTML.
                title={row.title}
                hints={[
                  `${labels.category[row.category]} · ${labels.severity[row.severity]}${row.city ? ` · ${row.city}` : ''}`,
                  formatDateTime(row.created_at),
                ]}
                badges={
                  <Badge tone={row.status === 'escalated' ? 'danger' : row.status === 'resolved' ? 'accent' : 'muted'}>
                    {labels.status[row.status]}
                  </Badge>
                }
                onClick={() => setOpen(row)}
              />
            ))}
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
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={handleCreate}
            disabled={!title.trim() || !description.trim() || create.isPending}
            className={primaryButtonClass}
          >
            {t('submit')}
          </button>
        </>
      }
    >
      <section className="ui-card">
        <UiField label={t('category')}>
          <select value={category} onChange={(e) => setCategory(e.target.value as IncidentCategory)}>
            {INCIDENT_CATEGORIES.map((value) => (
              <option key={value} value={value}>{labels.category[value]}</option>
            ))}
          </select>
        </UiField>
        <UiField label={t('cmSeverity')}>
          <select value={severity} onChange={(e) => setSeverity(e.target.value as typeof severity)}>
            {(['low', 'medium', 'high'] as const).map((value) => (
              <option key={value} value={value}>{labels.severity[value]}</option>
            ))}
          </select>
        </UiField>
        <UiField label={t('title')}>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
        </UiField>
        <UiField label={t('description')}>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={6} />
        </UiField>
      </section>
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
            <button type="button" onClick={onClose} className={secondaryButtonClass}>
              {t('cancel')}
            </button>
            <button type="button" onClick={handleUpdate} disabled={update.isPending} className={primaryButtonClass}>
              {t('save')}
            </button>
          </>
        )
      }
    >
      <div className="ui-list-page !pt-0">
        <section className="ui-card">
          <FactRows
            rows={[
              { label: t('category'), value: labels.category[incident.category] },
              {
                label: t('cmSeverity'),
                value: incident.severity === 'high'
                  ? <Badge tone="danger">{labels.severity[incident.severity]}</Badge>
                  : labels.severity[incident.severity],
              },
              {
                label: t('status'),
                value: <Badge tone={incident.status === 'escalated' ? 'danger' : 'accent'}>{labels.status[incident.status]}</Badge>,
              },
              { label: t('cmActor'), value: incident.reporter_name || '—' },
              { label: t('date'), value: formatDateTime(incident.created_at) },
              ...(incident.subject_name ? [{ label: t('cmMember'), value: incident.subject_name }] : []),
              ...(incident.event_title ? [{ label: t('cmTabEvents'), value: incident.event_title }] : []),
            ]}
          />
        </section>

        <section className="ui-card ui-card--padded">
          <p className="ui-row-title whitespace-pre-wrap break-words">{incident.description}</p>
        </section>

        {locked ? (
          <p role="alert" className="px-1 text-xs font-semibold text-error">{t('cmEscalatedLocked')}</p>
        ) : (
          <section className="ui-card">
            <UiField label={t('status')}>
              <select value={status} onChange={(e) => setStatus(e.target.value as IncidentStatus)}>
                {INCIDENT_STATUSES.map((value) => (
                  <option key={value} value={value}>{labels.status[value]}</option>
                ))}
              </select>
            </UiField>
            <UiField label={t('cmAddNote')}>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
            </UiField>
            {(status === 'resolved' || status === 'dismissed') && (
              <UiField label={t('cmResolution')}>
                <textarea value={resolution} onChange={(e) => setResolution(e.target.value)} rows={3} />
              </UiField>
            )}
          </section>
        )}
      </div>
    </CommunityModal>
  );
}
