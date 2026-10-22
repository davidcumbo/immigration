import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Package, Plus } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { invalidateScheduling } from '../../lib/bookings';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { rpcRefusal } from '../../lib/rpcFallback';
import {
  fetchMyServices, removeService, saveService, serviceErrorMessageKey,
  type MyServices, type ServiceOwner,
} from '../../lib/serviceCatalog';
import { ServiceCard } from '../booking/ServiceCard';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState, HubButton, HubCard, RowSkeletons, SectionHeading } from './HubPrimitives';
import { ServiceEditor } from './ServiceEditor';

/**
 * The specialist's catalogue in the Hub: each service as the owner's card, which carries the review
 * state, the upcoming bookings and the actions (edit or resubmit, pause or resume, remove). Every write
 * goes through the scheduling RPCs and invalidates the scheduling caches, so the Agenda and the public
 * page agree with what was just saved.
 */
export function ServicesSection() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const viewerId = user?.id ?? '';
  const [editor, setEditor] = useState<{ service: ServiceOwner | null } | null>(null);
  const [removing, setRemoving] = useState<ServiceOwner | null>(null);

  const { data, isError } = useQuery<MyServices>({
    queryKey: queryKeys.bookings.myServices(viewerId),
    queryFn: fetchMyServices,
    enabled: viewerId !== '',
    ...sensitiveQueryOptions(),
  });

  const pause = useMutation({
    mutationFn: (service: ServiceOwner) => saveService(service.id, { paused: !service.paused }),
    onSuccess: (saved) => {
      void invalidateScheduling(queryClient, viewerId);
      addToast(t(saved.paused ? 'servicePausedToast' : 'serviceResumedToast'), 'success');
    },
    onError: (error) => addToast(t(serviceErrorMessageKey(error).key), 'error'),
  });

  const remove = useMutation({
    mutationFn: (service: ServiceOwner) => removeService(service.id),
    onSuccess: (result) => {
      void invalidateScheduling(queryClient, viewerId);
      setRemoving(null);
      addToast(t(result === 'archived' ? 'serviceArchivedToast' : 'serviceRemovedToast'), 'success');
    },
    onError: (error) => {
      // The refusal names how many upcoming bookings still hold the service: the count goes into the message.
      const count = rpcRefusal(error)?.details ?? '';
      setRemoving(null);
      addToast(t(serviceErrorMessageKey(error).key).replace('{count}', count), 'error');
    },
  });

  if (isError) {
    return <EmptyState icon={<AlertCircle size={16} />} title={t('hubLoadError')} />;
  }

  const create = () => setEditor({ service: null });
  const edit = (service: ServiceOwner) => setEditor({ service });

  return (
    <div className="space-y-4">
      <SectionHeading
        title={t('hubNavServices')}
        description={t('serviceListDesc')}
        right={
          <HubButton variant="primary" onClick={create} disabled={!data}>
            <Plus size={13} />
            {t('serviceCreate')}
          </HubButton>
        }
      />

      {data && !data.ready && (
        <HubCard className="space-y-2 p-3 sm:p-4">
          <p className="ui-row-title">{t('servicesSetupTitle')}</p>
          <p className="ui-row-desc">{t('servicesSetupDesc')}</p>
          <Link to="/dashboard?section=availability" className="ui-pill ui-pill--primary ui-pill--keep-label">
            {t('servicesSetupAction')}
          </Link>
        </HubCard>
      )}

      <HubCard>
        {!data ? (
          <RowSkeletons count={3} />
        ) : data.services.length === 0 ? (
          <div className="p-3">
            <EmptyState
              icon={<Package size={16} />}
              title={t('servicesEmpty')}
              action={<HubButton variant="primary" onClick={create}>{t('serviceCreate')}</HubButton>}
            />
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {data.services.map((service) => {
              const rejected = service.status === 'rejected';
              return (
                <li key={service.id} className="p-3">
                  <ServiceCard
                    variant="owner"
                    service={service}
                    videoOpen={data.videoAvailable}
                    busy={pause.isPending || remove.isPending}
                    onEdit={rejected ? undefined : () => edit(service)}
                    onResubmit={rejected ? () => edit(service) : undefined}
                    onTogglePause={() => pause.mutate(service)}
                    onRemove={() => setRemoving(service)}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </HubCard>

      {editor && data && (
        <ServiceEditor service={editor.service} myServices={data} onClose={() => setEditor(null)} />
      )}

      <ConfirmDialog
        open={removing !== null}
        title={t('serviceRemoveTitle')}
        message={t('serviceRemoveMessage')}
        confirmLabel={t('serviceRemoveConfirm')}
        destructive
        busy={remove.isPending}
        onConfirm={() => {
          if (removing) remove.mutate(removing);
        }}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}

export default ServicesSection;
